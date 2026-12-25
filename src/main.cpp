#include "config/loader_config.hpp"
#include "fs/fat32_scanner.hpp"
#include "fs/fat32_splitter.hpp"
#include "launcher/title_launcher.hpp"
#include "ui/gamepad_ui.hpp"

#include <coreinit/screen.h>
#include <coreinit/thread.h>
#include <coreinit/time.h>
#include <dirent.h>
#include <mocha/mocha.h>
#include <sysapp/launch.h>
#include <vpad/input.h>
#include <whb/proc.h>
#include <algorithm>
#include <array>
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
    std::string mountPath;
    std::string message;
};

std::size_t alignUp256(std::size_t value) {
    return (value + 0xFF) & ~static_cast<std::size_t>(0xFF);
}

bool isMountPointReadable(const std::string& path) {
    if (path.empty()) {
        return false;
    }
    // opendir() est plus fiable que stat()/exists() sur certains devoptab Wii U
    if (DIR* dir = ::opendir(path.c_str())) {
        ::closedir(dir);
        return true;
    }
    std::error_code ec;
    return std::filesystem::is_directory(path, ec) && !ec;
}

UsbMountStatus checkUsbFat32Mount(MochaSession& mocha) {
    // Sous Aroma, fatloader_u.wuhb tourne depuis la carte SD (fs:/vol/external01).
    // libmocha ne monte pas automatiquement un disque USB FAT32 (contrairement au cIOS
    // de la vWii dans USB Loader GX). On verifie la config puis les points devoptab usuels.
    const MochaUtilsStatus st = mocha.init();
    if (st != MOCHA_RESULT_SUCCESS && st != MOCHA_RESULT_ALREADY_EXISTS) {
        const char* errText = Mocha_GetStatusStr(st);
        return {false, "", std::string("Erreur libmocha : ") + (errText ? errText : "inconnue")};
    }

    const std::string configured(fatloader::config::kUsbMountPoint);
    const std::array<std::string_view, 7> fallbackMounts = {
        "usb_fat32:/",
        "usb01:/",
        "storage_usb01:/",
        "usb:/",
        "usb0:/",
        "usb1:/",
        "fat0:/",
    };

    std::vector<std::string> candidates;
    candidates.reserve(fallbackMounts.size() + 1);
    if (!configured.empty()) {
        candidates.push_back(configured);
    }
    for (std::string_view candidate : fallbackMounts) {
        const std::string candidateStr(candidate);
        if (std::find(candidates.begin(), candidates.end(), candidateStr) == candidates.end()) {
            candidates.push_back(candidateStr);
        }
    }

    for (const std::string& candidate : candidates) {
        if (isMountPointReadable(candidate)) {
            return {true, candidate, candidate + " detecte (driver FAT32 externe)."};
        }
    }

    return {false, "", "Aucun pilote USB FAT32 integre (mode Wii U/Aroma)."};
}

std::string findReadableSdMount() {
    const std::array<std::string_view, 2> sdCandidates = {
        fatloader::config::kSdMountPoint,
        "sd:/",
    };
    for (std::string_view candidate : sdCandidates) {
        const std::string candidateStr(candidate);
        if (isMountPointReadable(candidateStr)) {
            return candidateStr;
        }
    }
    return {};
}

bool triggerAutoSplit(fatloader::fs::GameEntry& game,
                      fatloader::ui::UiState& state,
                      const std::vector<std::size_t>& filtered,
                      bool& exitViaSelectRequested) {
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
            if (err == VPAD_READ_SUCCESS) {
                if (st.trigger & VPAD_BUTTON_MINUS) {
                    exitViaSelectRequested = true;
                    return false;
                }
                if (st.trigger & VPAD_BUTTON_B) {
                    return false;
                }
            }
            return true;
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
    UsbMountStatus usbStatus{};
    bool initialScanPending = true;
    bool exitTransitionPending = false;

    auto requestExitToMenu = [&]() {
        if (exitTransitionPending) {
            return;
        }
        exitTransitionPending = true;
        state.statusMessage = "Fermeture... Retour au menu Wii U.";
        fatloader::ui::renderFrame(state, filtered);
        mocha.deinit();
        SYSLaunchMenu();
    };

    auto performStorageScan = [&]() {
        usbStatus = checkUsbFat32Mount(mocha);
        state.usbFat32Mounted = usbStatus.ready;
        state.sdFallbackChecked = false;
        state.selectedIndex = 0;

        if (usbStatus.ready) {
            state.activeSourceLabel = "USB";
            state.statusMessage = "Analyse de " + usbStatus.mountPath + " en cours...";
            fatloader::ui::renderFrame(state, filtered);
            fatloader::fs::Fat32Scanner scanner(usbStatus.mountPath);
            state.games = scanner.scanAll();
            filtered = fatloader::ui::getFilteredIndices(state);
            state.statusMessage = usbStatus.mountPath + " pret (" + std::to_string(state.games.size()) + " titres).";
            return;
        }

        const std::string sdRoot = findReadableSdMount();
        if (!sdRoot.empty()) {
            state.sdFallbackChecked = true;
            state.activeSourceLabel = "SD";
            state.statusMessage = "Pas de pilote USB FAT32. Analyse SD...";
            fatloader::ui::renderFrame(state, filtered);
            fatloader::fs::Fat32Scanner sdScanner(sdRoot);
            state.games = sdScanner.scanAll();
            filtered = fatloader::ui::getFilteredIndices(state);
            if (!state.games.empty()) {
                state.statusMessage = "SD active (" + std::to_string(state.games.size()) + " titres) - USB sans pilote.";
            } else {
                state.statusMessage = "Pas de pilote USB FAT32 (SD OK: 0 jeu). [L] vWii.";
            }
            return;
        }

        state.activeSourceLabel = "NO-USB";
        state.games.clear();
        filtered.clear();
        state.statusMessage = "Pas de pilote USB FAT32. [L] vWii ou [-] Quitter.";
    };

    auto launchVwiiNow = [&]() {
        const auto res = fatloader::launcher::launchVwiiForwarder(
            std::string(fatloader::config::kVwiiForwarderId)
        );
        state.statusMessage = res.message;
        if (res.exitRequested) {
            exitTransitionPending = true;
            fatloader::ui::renderFrame(state, filtered);
            mocha.deinit(); // Libere Mocha avant la transition vWii
        }
    };

    VPADStatus vpadStatus{};
    VPADReadError vpadError{};

    while (WHBProcIsRunning()) {
        if (exitTransitionPending) {
            // Ne plus appeler OSScreenFlipBuffersEx/VPADRead pendant la transition Cafe OS
            OSSleepTicks(OSMillisecondsToTicks(kFrameSleepMs));
            continue;
        }

        if (initialScanPending) {
            initialScanPending = false;
            performStorageScan();
            fatloader::ui::renderFrame(state, filtered);
            OSSleepTicks(OSMillisecondsToTicks(kFrameSleepMs));
            continue;
        }

        if (!filtered.empty() && state.selectedIndex >= filtered.size()) {
            state.selectedIndex = filtered.size() - 1;
        }

        VPADRead(VPAD_CHAN_0, &vpadStatus, 1, &vpadError);
        if (vpadError == VPAD_READ_SUCCESS) {
            if (vpadStatus.trigger & VPAD_BUTTON_MINUS) {
                requestExitToMenu();
                OSSleepTicks(OSMillisecondsToTicks(kFrameSleepMs));
                continue;
            } else if (vpadStatus.trigger & VPAD_BUTTON_L) {
                launchVwiiNow();
                if (exitTransitionPending) {
                    OSSleepTicks(OSMillisecondsToTicks(kFrameSleepMs));
                    continue;
                }
            } else if ((vpadStatus.trigger & VPAD_BUTTON_DOWN) && !filtered.empty()) {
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
                state.statusMessage = "Chargement... Verification USB FAT32 et SD...";
                fatloader::ui::renderFrame(state, filtered);
                performStorageScan();
            } else if ((vpadStatus.trigger & VPAD_BUTTON_R) && !filtered.empty()) {
                bool exitViaSelect = false;
                triggerAutoSplit(state.games[filtered[state.selectedIndex]], state, filtered, exitViaSelect);
                if (exitViaSelect) {
                    requestExitToMenu();
                    OSSleepTicks(OSMillisecondsToTicks(kFrameSleepMs));
                    continue;
                }
            } else if ((vpadStatus.trigger & VPAD_BUTTON_A) && !filtered.empty()) {
                auto& current = state.games[filtered[state.selectedIndex]];
                bool canLaunch = true;
                if (current.status == fatloader::fs::Fat32Status::SplitRequired &&
                    fatloader::config::kAutoSplitOver4Gb) {
                    bool exitViaSelect = false;
                    canLaunch = triggerAutoSplit(current, state, filtered, exitViaSelect);
                    if (exitViaSelect) {
                        requestExitToMenu();
                        OSSleepTicks(OSMillisecondsToTicks(kFrameSleepMs));
                        continue;
                    }
                }
                if (canLaunch) {
                    const auto res = fatloader::launcher::launchGame(current);
                    state.statusMessage = res.message;
                    if (res.exitRequested) {
                        exitTransitionPending = true;
                        fatloader::ui::renderFrame(state, filtered);
                        mocha.deinit(); // Libere Mocha avant la transition vWii
                        OSSleepTicks(OSMillisecondsToTicks(kFrameSleepMs));
                        continue;
                    }
                }
            }
        }

        fatloader::ui::renderFrame(state, filtered);
        OSSleepTicks(OSMillisecondsToTicks(kFrameSleepMs));
    }

    // Ne JAMAIS appeler OSScreenClearBufferEx/OSScreenFlipBuffersEx apres la sortie
    // de WHBProcIsRunning() : sous Aroma le foreground est deja libere (cause de blocage).
    mocha.deinit();
    OSScreenShutdown();
    std::free(tvBuf);
    std::free(drcBuf);
    WHBProcShutdown();
    return 0;
}
