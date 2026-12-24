#include "config/loader_config.hpp"
#include "fs/fat32_scanner.hpp"
#include "fs/fat32_splitter.hpp"
#include "launcher/title_launcher.hpp"
#include "ui/gamepad_ui.hpp"

#include <coreinit/screen.h>
#include <mocha/mocha.h>
#include <vpad/input.h>
#include <whb/proc.h>
#include <cstdlib>
#include <filesystem>
#include <string>

namespace {

bool mountExternalUsbFat32() {
    // Sous Aroma, l'application .wuhb tourne depuis la carte SD (fs:/vol/external01).
    // libmocha initialise le canal d'acces etendue pour monter le second peripherique USB FAT32.
    if (Mocha_InitLibrary() != MOCHA_RESULT_SUCCESS) {
        return false;
    }
    // Le montage concret de usb_fat32:/ s'appuie sur le driver
    // FAT32 / fatfs (partition USB MBR non chiffree) ou le plugin USB-FAT32 actif.
    const std::string usbRoot = std::string(fatloader::config::kUsbMountPoint);
    std::error_code ec;
    return std::filesystem::exists(usbRoot, ec);
}

void triggerAutoSplit(fatloader::fs::GameEntry& game,
                      fatloader::ui::UiState& state) {
    const std::filesystem::path src(game.rootPath);
    const std::string outDir = src.parent_path().string();
    const bool isWbfs = (game.format == fatloader::fs::GameFormat::Wbfs ||
                         game.format == fatloader::fs::GameFormat::Iso);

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
    if (outcome.ok && outcome.wasSplit) {
        game.parts = outcome.createdParts;
        game.largestFileBytes = fatloader::config::kWbfsSplitBytes;
        game.status = fatloader::fs::Fat32Status::Ready;
    }
}

} // namespace

int main() {
    WHBProcInit();

    OSScreenInit();
    const std::size_t tvSize  = (OSScreenGetBufferSizeEx(SCREEN_TV) + 0xFF) & ~static_cast<std::size_t>(0xFF);
    const std::size_t drcSize = (OSScreenGetBufferSizeEx(SCREEN_DRC) + 0xFF) & ~static_cast<std::size_t>(0xFF);
    void* tvBuf  = std::aligned_alloc(0x100, tvSize);
    void* drcBuf = std::aligned_alloc(0x100, drcSize);
    OSScreenSetBufferEx(SCREEN_TV, tvBuf);
    OSScreenSetBufferEx(SCREEN_DRC, drcBuf);
    OSScreenEnableEx(SCREEN_TV, true);
    OSScreenEnableEx(SCREEN_DRC, true);

    const bool usbReady = mountExternalUsbFat32();

    fatloader::fs::Fat32Scanner scanner(std::string(fatloader::config::kUsbMountPoint));
    fatloader::ui::UiState state;
    state.games = scanner.scanAll();
    state.statusMessage = usbReady && scanner.isMountAccessible()
        ? "USB FAT32 monte depuis l'app SD Aroma."
        : "Branchez le disque USB FAT32 sur " + std::string(fatloader::config::kUsbMountPoint);

    VPADStatus vpadStatus{};
    VPADReadError vpadError{};

    while (WHBProcIsRunning()) {
        VPADRead(VPAD_CHAN_0, &vpadStatus, 1, &vpadError);
        if (vpadError == VPAD_READ_SUCCESS) {
            if (vpadStatus.trigger & VPAD_BUTTON_DOWN && !state.games.empty()) {
                state.selectedIndex = (state.selectedIndex + 1) % state.games.size();
            } else if (vpadStatus.trigger & VPAD_BUTTON_UP && !state.games.empty()) {
                state.selectedIndex = (state.selectedIndex + state.games.size() - 1) % state.games.size();
            } else if (vpadStatus.trigger & VPAD_BUTTON_X) {
                if (state.filter == fatloader::ui::PlatformFilter::All)
                    state.filter = fatloader::ui::PlatformFilter::WiiU;
                else if (state.filter == fatloader::ui::PlatformFilter::WiiU)
                    state.filter = fatloader::ui::PlatformFilter::Wii;
                else
                    state.filter = fatloader::ui::PlatformFilter::All;
                state.selectedIndex = 0;
            } else if (vpadStatus.trigger & VPAD_BUTTON_Y) {
                state.games = scanner.scanAll();
                state.selectedIndex = 0;
                state.statusMessage = "Analyse USB terminee (" + std::to_string(state.games.size()) + " titres).";
            } else if (vpadStatus.trigger & VPAD_BUTTON_R && !state.games.empty()) {
                triggerAutoSplit(state.games[state.selectedIndex], state);
            } else if (vpadStatus.trigger & VPAD_BUTTON_A && !state.games.empty()) {
                auto& current = state.games[state.selectedIndex];
                if (current.status == fatloader::fs::Fat32Status::SplitRequired &&
                    fatloader::config::kAutoSplitOver4Gb) {
                    triggerAutoSplit(current, state);
                }
                const auto res = fatloader::launcher::launchGame(current);
                state.statusMessage = res.message;
            }
        }

        fatloader::ui::renderFrame(state);
    }

    Mocha_DeInitLibrary();
    OSScreenShutdown();
    std::free(tvBuf);
    std::free(drcBuf);
    WHBProcShutdown();
    return 0;
}
