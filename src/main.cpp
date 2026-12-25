#include "config/loader_config.hpp"
#include "fs/fat32_scanner.hpp"
#include "fs/fat32_splitter.hpp"
#include "launcher/title_launcher.hpp"
#include "ui/gamepad_ui.hpp"

#include <coreinit/screen.h>
#include <coreinit/thread.h>
#include <coreinit/time.h>
#include <mocha/mocha.h>
#include <vpad/input.h>
#include <whb/proc.h>
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <filesystem>
#include <string>
#include <vector>

namespace {

constexpr std::uint64_t kFrameSleepMs = 16; // ~60 Hz, evite la saturation CPU/VPAD

class MochaSession {
public:
    ~MochaSession() {
        deinit();
    }

    MochaUtilsStatus init() {
        if (initialized_) {
            return MOCHA_RESULT_SUCCESS;
        }
        const MochaUtilsStatus status = Mocha_InitLibrary();
        if (status == MOCHA_RESULT_SUCCESS) {
            initialized_ = true;
            ownsLibrary_ = true;
        } else if (status == MOCHA_RESULT_ALREADY_EXISTS) {
            initialized_ = true;
            ownsLibrary_ = false;
        }
        return status;
    }

    void deinit() {
        if (initialized_ && ownsLibrary_) {
            Mocha_DeInitLibrary();
        }
        initialized_ = false;
        ownsLibrary_ = false;
    }

    bool isInitialized() const noexcept {
        return initialized_;
    }

private:
    bool initialized_ = false;
    bool ownsLibrary_ = false;
};

struct UsbMountStatus {
    bool ready = false;
    std::string message;
};

std::size_t alignUp256(std::size_t value) {
    return (value + 0xFF) & ~static_cast<std::size_t>(0xFF);
}

UsbMountStatus checkUsbFat32Mount(MochaSession& mocha) {
    // Sous Aroma, fatloader_u.wuhb tourne depuis la carte SD (fs:/vol/external01).
    // Cette fonction NE MONTE PAS le volume USB FAT32 : elle initialise libmocha
    // puis verifie uniquement si usb_fat32:/ est deja expose par un driver/plugin
    // devoptab FAT32 externe (ex: fatfs) actif cote Aroma/newlib.
    const MochaUtilsStatus st = mocha.init();
    if (st != MOCHA_RESULT_SUCCESS && st != MOCHA_RESULT_ALREADY_EXISTS) {
        const char* errText = Mocha_GetStatusStr(st);
        return {false, std::string("Erreur libmocha : ") + (errText ? errText : "inconnue")};
    }

    const std::string usbRoot(fatloader::config::kUsbMountPoint);
    std::error_code ec;
    if (!std::filesystem::exists(usbRoot, ec) || ec) {
        return {false, "Aucun montage " + usbRoot + " (driver FAT32 externe requis)."};
    }
    ec.clear();
    if (!std::filesystem::is_directory(usbRoot, ec) || ec) {
        return {false, usbRoot + " non lisible (driver FAT32 externe requis)."};
    }
    return {true, usbRoot + " detecte (monte par driver FAT32 externe)."};
}

bool triggerAutoSplit(fatloader::fs::GameEntry& game,
                      fatloader::ui::UiState& state,
                      const std::vector<std::size_t>& filtered) {
    if (game.format == fatloader::fs::GameFormat::LoadiineFolder) {
        state.statusMessage = "Dossier Loadiine incompatible avec le decoupage brut.";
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
            if (!WHBProcIsRunning()) {
                return false; // Annulation propre sur HOME / Power
            }
            const int pct = p.totalBytes > 0
                ? static_cast<int>((p.bytesWritten * 100ULL) / p.totalBytes)
                : 0;
            state.statusMessage = "Decoupe " + p.activeFilename + " (" +
                                  std::to_string(p.currentPart) + "/" +
                                  std::to_string(p.totalParts) + ") " +
                                  std::to_string(pct) + "% [B] Annuler";
            fatloader::ui::renderFrame(state, filtered);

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
        game.largestFileBytes = outcome.largestPartBytes;
        game.status = (game.largestFileBytes <= fatloader::config::kFat32MaxFileBytes)
            ? fatloader::fs::Fat32Status::Ready
            : fatloader::fs::Fat32Status::SplitRequired;
    }
    return true;
}

} // namespace

int main() {
    WHBProcInit();
    VPADInit();
    OSScreenInit();

    const std::size_t tvSize = alignUp256(static_cast<std::size_t>(OSScreenGetBufferSizeEx(SCREEN_TV)));
    const std::size_t drcSize = fatloader::config::kGamepadMirror
        ? alignUp256(static_cast<std::size_t>(OSScreenGetBufferSizeEx(SCREEN_DRC)))
        : 0;

    void* tvBuf = (tvSize > 0) ? std::aligned_alloc(0x100, tvSize) : nullptr;
    void* drcBuf = (drcSize > 0) ? std::aligned_alloc(0x100, drcSize) : nullptr;

    if (!tvBuf || (fatloader::config::kGamepadMirror && !drcBuf)) {
        OSScreenShutdown();
        std::free(tvBuf);
        std::free(drcBuf);
        WHBProcShutdown();
        return 1;
    }

    OSScreenSetBufferEx(SCREEN_TV, tvBuf);
    OSScreenEnableEx(SCREEN_TV, true);
    if constexpr (fatloader::config::kGamepadMirror) {
        OSScreenSetBufferEx(SCREEN_DRC, drcBuf);
        OSScreenEnableEx(SCREEN_DRC, true);
    } else {
        OSScreenEnableEx(SCREEN_DRC, false);
    }

    fatloader::ui::setScreenBuffers(tvBuf, tvSize, drcBuf, drcSize);
    fatloader::ui::clearAllBuffers();

    fatloader::ui::UiState state;
    std::vector<std::size_t> filtered;
    // Premier ecran affiche et flippe avant MochaSession / checkUsbFat32Mount / scanAll
    state.statusMessage = "Chargement... Verification libmocha et usb_fat32:/...";
    fatloader::ui::renderFrame(state, filtered);

    MochaSession mocha;
    fatloader::fs::Fat32Scanner scanner(std::string(fatloader::config::kUsbMountPoint));
    UsbMountStatus usbStatus{};
    bool initialScanPending = true;
    bool exitTransitionPending = false;

    VPADStatus vpadStatus{};
    VPADReadError vpadError{};

    while (WHBProcIsRunning()) {
        if (initialScanPending) {
            initialScanPending = false;
            usbStatus = checkUsbFat32Mount(mocha);
            if (usbStatus.ready) {
                state.statusMessage = "Analyse USB en cours (driver externe)...";
                fatloader::ui::renderFrame(state, filtered);
                state.games = scanner.scanAll();
                state.selectedIndex = 0;
                filtered = fatloader::ui::getFilteredIndices(state);
                state.statusMessage = "usb_fat32:/ pret (" + std::to_string(state.games.size()) + " titres, driver externe).";
            } else {
                state.statusMessage = usbStatus.message;
            }
            fatloader::ui::renderFrame(state, filtered);
            OSSleepTicks(OSMillisecondsToTicks(kFrameSleepMs));
            continue;
        }

        if (!filtered.empty() && state.selectedIndex >= filtered.size()) {
            state.selectedIndex = filtered.size() - 1;
        }

        if (!exitTransitionPending) {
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
                    filtered = fatloader::ui::getFilteredIndices(state);
                } else if (vpadStatus.trigger & VPAD_BUTTON_Y) {
                    state.statusMessage = "Chargement... Verification libmocha et usb_fat32:/...";
                    fatloader::ui::renderFrame(state, filtered);
                    usbStatus = checkUsbFat32Mount(mocha);
                    state.games = usbStatus.ready ? scanner.scanAll() : std::vector<fatloader::fs::GameEntry>{};
                    state.selectedIndex = 0;
                    filtered = fatloader::ui::getFilteredIndices(state);
                    state.statusMessage = usbStatus.ready
                        ? "Analyse terminee (" + std::to_string(state.games.size()) + " titres, driver externe)."
                        : usbStatus.message;
                } else if ((vpadStatus.trigger & VPAD_BUTTON_R) && !filtered.empty()) {
                    triggerAutoSplit(state.games[filtered[state.selectedIndex]], state, filtered);
                } else if ((vpadStatus.trigger & VPAD_BUTTON_A) && !filtered.empty()) {
                    auto& current = state.games[filtered[state.selectedIndex]];
                    bool canLaunch = true;
                    if (current.status == fatloader::fs::Fat32Status::SplitRequired &&
                        fatloader::config::kAutoSplitOver4Gb) {
                        canLaunch = triggerAutoSplit(current, state, filtered);
                    }
                    if (canLaunch) {
                        const auto res = fatloader::launcher::launchGame(current);
                        state.statusMessage = res.message;
                        if (res.exitRequested) {
                            exitTransitionPending = true;
                            mocha.deinit(); // Libere Mocha avant la transition vWii
                        }
                    }
                }
            }
        }

        fatloader::ui::renderFrame(state, filtered);
        OSSleepTicks(OSMillisecondsToTicks(kFrameSleepMs));
    }

    fatloader::ui::clearAllBuffers();
    mocha.deinit();
    OSScreenShutdown();
    std::free(tvBuf);
    std::free(drcBuf);
    WHBProcShutdown();
    return 0;
}
