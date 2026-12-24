#include "config/loader_config.hpp"
#include "fs/fat32_scanner.hpp"
#include "fs/fat32_splitter.hpp"
#include "launcher/title_launcher.hpp"
#include "ui/gamepad_ui.hpp"

#include <coreinit/screen.h>
#include <mocha/mocha.h>
#include <vpad/input.h>
#include <whb/proc.h>
#include <algorithm>
#include <cstdlib>
#include <filesystem>
#include <string>

namespace {

bool mountExternalUsbFat32(bool& mochaInitialized) {
    // Sous Aroma, l'application fatloader_u.wuhb tourne depuis la carte SD (fs:/vol/external01).
    // libmocha initialise le canal d'acces etendu pour monter le second peripherique USB FAT32.
    if (!mochaInitialized) {
        if (Mocha_InitLibrary() != MOCHA_RESULT_SUCCESS) {
            return false;
        }
        mochaInitialized = true;
    }
    // Le montage concret de usb_fat32:/ s'appuie sur le driver
    // FAT32 / fatfs (partition USB MBR non chiffree) ou le plugin USB-FAT32 actif.
    const std::string usbRoot = std::string(fatloader::config::kUsbMountPoint);
    std::error_code ec;
    return std::filesystem::exists(usbRoot, ec) && !ec;
}

bool triggerAutoSplit(fatloader::fs::GameEntry& game,
                      fatloader::ui::UiState& state) {
    if (game.format == fatloader::fs::GameFormat::LoadiineFolder) {
        state.statusMessage = "Dossier Loadiine incompatible avec le decoupage brut : reconvertissez le fichier > 4 Gio.";
        return false;
    }

    const std::filesystem::path src(game.rootPath);
    const std::string outDir = src.parent_path().string();
    const bool isWbfs = (game.format == fatloader::fs::GameFormat::Wbfs);

    const auto outcome = fatloader::fs::splitFileIfNeeded(
        game.rootPath,
        outDir,
        isWbfs,
        fatloader::config::kWbfsSplitBytes,
        fatloader::config::kSplitBufferBytes,
        [&](const fatloader::fs::SplitProgress& p) {
            const int pct = p.totalBytes > 0
                ? static_cast<int>((p.bytesWritten * 100ULL) / p.totalBytes)
                : 0;
            state.statusMessage = "Decoupe " + p.activeFilename + " (" +
                                  std::to_string(p.currentPart) + "/" +
                                  std::to_string(p.totalParts) + ") " +
                                  std::to_string(pct) + "%  [B] Annuler";
            fatloader::ui::renderFrame(state);

            VPADStatus st{};
            VPADReadError err{};
            VPADRead(VPAD_CHAN_0, &st, 1, &err);
            return !(err == VPAD_READ_SUCCESS && (st.trigger & VPAD_BUTTON_B));
        }
    );

    state.statusMessage = outcome.message;
    if (!outcome.ok) {
        return false;
    }
    if (outcome.wasSplit) {
        game.parts.clear();
        for (const auto& fullPath : outcome.createdParts) {
            game.parts.push_back(std::filesystem::path(fullPath).filename().string());
        }
        std::sort(game.parts.begin(), game.parts.end());
        if (!outcome.createdParts.empty()) {
            game.rootPath = outcome.createdParts.front();
        }
        game.largestFileBytes = fatloader::config::kWbfsSplitBytes;
        game.status = fatloader::fs::Fat32Status::Ready;
    }
    return true;
}

} // namespace

int main() {
    WHBProcInit();

    OSScreenInit();
    const std::size_t tvSize  = (OSScreenGetBufferSizeEx(SCREEN_TV) + 0xFF) & ~static_cast<std::size_t>(0xFF);
    const std::size_t drcSize = (OSScreenGetBufferSizeEx(SCREEN_DRC) + 0xFF) & ~static_cast<std::size_t>(0xFF);
    void* tvBuf  = std::aligned_alloc(0x100, tvSize);
    void* drcBuf = std::aligned_alloc(0x100, drcSize);
    if (!tvBuf || !drcBuf) {
        OSScreenShutdown();
        std::free(tvBuf);
        std::free(drcBuf);
        WHBProcShutdown();
        return 1;
    }

    OSScreenSetBufferEx(SCREEN_TV, tvBuf);
    OSScreenSetBufferEx(SCREEN_DRC, drcBuf);
    OSScreenEnableEx(SCREEN_TV, true);
    OSScreenEnableEx(SCREEN_DRC, fatloader::config::kGamepadMirror);
    fatloader::ui::setScreenBuffers(tvBuf, tvSize, drcBuf, drcSize);

    bool mochaInitialized = false;
    bool usbReady = mountExternalUsbFat32(mochaInitialized);

    fatloader::fs::Fat32Scanner scanner(std::string(fatloader::config::kUsbMountPoint));
    fatloader::ui::UiState state;
    state.games = scanner.scanAll();
    state.statusMessage = usbReady && scanner.isMountAccessible()
        ? "USB FAT32 monte depuis l'app SD Aroma."
        : "Branchez le disque USB FAT32 sur " + std::string(fatloader::config::kUsbMountPoint);

    VPADStatus vpadStatus{};
    VPADReadError vpadError{};

    while (WHBProcIsRunning()) {
        const auto filtered = fatloader::ui::getFilteredIndices(state);
        if (!filtered.empty() && state.selectedIndex >= filtered.size()) {
            state.selectedIndex = filtered.size() - 1;
        }

        VPADRead(VPAD_CHAN_0, &vpadStatus, 1, &vpadError);
        if (vpadError == VPAD_READ_SUCCESS) {
            if ((vpadStatus.trigger & VPAD_BUTTON_DOWN) && !filtered.empty()) {
                state.selectedIndex = (state.selectedIndex + 1) % filtered.size();
            } else if ((vpadStatus.trigger & VPAD_BUTTON_UP) && !filtered.empty()) {
                state.selectedIndex = (state.selectedIndex + filtered.size() - 1) % filtered.size();
            } else if (vpadStatus.trigger & VPAD_BUTTON_X) {
                if (state.filter == fatloader::ui::PlatformFilter::All)
                    state.filter = fatloader::ui::PlatformFilter::WiiU;
                else if (state.filter == fatloader::ui::PlatformFilter::WiiU)
                    state.filter = fatloader::ui::PlatformFilter::Wii;
                else
                    state.filter = fatloader::ui::PlatformFilter::All;
                state.selectedIndex = 0;
            } else if (vpadStatus.trigger & VPAD_BUTTON_Y) {
                usbReady = mountExternalUsbFat32(mochaInitialized);
                state.games = scanner.scanAll();
                state.selectedIndex = 0;
                state.statusMessage = usbReady
                    ? "Analyse USB terminee (" + std::to_string(state.games.size()) + " titres)."
                    : "Peripherique USB FAT32 introuvable.";
            } else if ((vpadStatus.trigger & VPAD_BUTTON_R) && !filtered.empty()) {
                triggerAutoSplit(state.games[filtered[state.selectedIndex]], state);
            } else if ((vpadStatus.trigger & VPAD_BUTTON_A) && !filtered.empty()) {
                auto& current = state.games[filtered[state.selectedIndex]];
                bool canLaunch = true;
                if (current.status == fatloader::fs::Fat32Status::SplitRequired &&
                    fatloader::config::kAutoSplitOver4Gb) {
                    canLaunch = triggerAutoSplit(current, state);
                }
                if (canLaunch) {
                    const auto res = fatloader::launcher::launchGame(current);
                    state.statusMessage = res.message;
                }
            }
        }

        fatloader::ui::renderFrame(state);
    }

    if (mochaInitialized) {
        Mocha_DeInitLibrary();
    }
    OSScreenShutdown();
    std::free(tvBuf);
    std::free(drcBuf);
    WHBProcShutdown();
    return 0;
}
