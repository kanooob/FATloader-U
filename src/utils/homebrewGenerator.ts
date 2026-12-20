import type { HomebrewSourceFile, LoaderConfig } from '../types';
import { WBFS_SPLIT_2GIB_BYTES, WBFS_SPLIT_4GIB_BYTES } from './fat32';
import type { SimVerEvaluation } from './simver';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeCppString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Generates a realistic, compilable devkitPPC + WUT + Aroma C++ Wii U homebrew repository
 * parameterized directly by the user's LoaderConfig and auto-evaluated SimVer release.
 */
export function generateHomebrewProject(
  config: LoaderConfig,
  simver: SimVerEvaluation
): HomebrewSourceFile[] {
  const splitBoundary = config.splitSizeMode === '2gib-safe' ? WBFS_SPLIT_2GIB_BYTES : WBFS_SPLIT_4GIB_BYTES;
  const isAroma = config.environment === 'Aroma';
  const targetArtifact = isAroma ? 'fatloader_u.wuhb' : 'fatloader_u.rpx';
  const fwdId = config.vwiiForwarderId.trim().toUpperCase().slice(0, 4) || 'UNEO';

  const configIni = `; Configuration FATLoader U (SimVer v${simver.version})
; Copier vers sd:/wiiu/apps/fatloader_u/config.ini

[storage]
mount_point=${config.usbMountPoint}
wiiu_games_dir=/wiiu/games
wiiu_wua_dir=/wiiu/roms
wii_wbfs_dir=/wbfs
wii_iso_dir=/games
fat32_patch_mode=${config.fat32PatchMode}
fat32_cluster_kb=${config.clusterSizeKb}
wbfs_split_bytes=${splitBoundary}

[vwii]
forwarder_title_id=${fwdId}
loader_name=${config.vwiiLoaderName}
video_mode=${config.videoMode}

[ui]
environment=${config.environment}
language=${config.language}
gamepad_mirror=${config.gamepadMirror ? 'true' : 'false'}
auto_boot_last=${config.autoBootLast ? 'true' : 'false'}
debug_log=${config.enableDebugLog ? 'true' : 'false'}
version=${simver.version}
`;

  const cmakeLists = `cmake_minimum_required(VERSION 3.16)
project(fatloader_u VERSION ${simver.major}.${simver.minor}.${simver.patch} LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT DEFINED ENV{DEVKITPRO})
  message(FATAL_ERROR "DEVKITPRO non defini. Utilisez ./build.sh ou l'image Docker devkitpro/devkitppc.")
endif()

add_executable(fatloader_u
  src/main.cpp
  src/fs/fat32_scanner.cpp
  src/launcher/title_launcher.cpp
  src/ui/gamepad_ui.cpp
)

target_include_directories(fatloader_u PRIVATE src)

target_link_libraries(fatloader_u PRIVATE
  wut
  m
)

wut_create_rpx(fatloader_u)

${isAroma ? `wut_create_wuhb(fatloader_u
  NAME "FATLoader U"
  SHORTNAME "FATLoader U"
  AUTHOR "Communaute Homebrew"
  ICON \${CMAKE_SOURCE_DIR}/assets/icon.png
  TVSPLASH \${CMAKE_SOURCE_DIR}/assets/splash_tv.png
  DRCSPLASH \${CMAKE_SOURCE_DIR}/assets/splash_drc.png
)` : `# Mode Tiramisu : deploie fatloader_u.rpx + meta/meta.xml dans sd:/wiiu/apps/fatloader_u/`}
`;

  const makefile = `# Makefile alternatif pour devkitPPC + WUT (SimVer v${simver.version})
ifeq ($(strip $(DEVKITPRO)),)
$(error "Definissez DEVKITPRO dans votre environnement (ex: export DEVKITPRO=/opt/devkitpro)")
endif

include $(DEVKITPRO)/wut/share/wut_rules

TARGET      := fatloader_u
SOURCES     := src src/fs src/launcher src/ui
INCLUDES    := src
CFLAGS      := -O2 -Wall -Wextra $(MACHDEP)
CXXFLAGS    := $(CFLAGS) -std=gnu++20
LIBS        := -lwut -lm

ifeq ($(strip $(BUILD)),)
export BUILD := build
endif

CFILES      := $(foreach dir,$(SOURCES),$(wildcard $(dir)/*.c))
CPPFILES    := $(foreach dir,$(SOURCES),$(wildcard $(dir)/*.cpp))
OFILES      := $(CPPFILES:.cpp=.o) $(CFILES:.c=.o)

all: ${targetArtifact}

${targetArtifact}: $(TARGET).rpx
${isAroma ? `\t@wuhbtool $< $@ --name="FATLoader U" --short-name="FATLoader U" --author="FATLoader U"` : `\t@cp $< $@`}

$(TARGET).rpx: $(OFILES)
\t@$(CXX) $(LDFLAGS) $(OFILES) $(LIBS) -o $(TARGET).elf
\t@elf2rpl $(TARGET).elf $@

clean:
\trm -f $(OFILES) $(TARGET).elf $(TARGET).rpx ${targetArtifact}
`;

  const loaderConfigHpp = `#pragma once
#include <cstdint>
#include <string_view>

namespace fatloader::config {

inline constexpr std::string_view kAppName         = "FATLoader U";
inline constexpr std::string_view kSimVer          = "${simver.version}";
inline constexpr std::string_view kSimVerStage     = "${simver.stageLabel}";
inline constexpr std::string_view kEnvironment     = "${escapeCppString(config.environment)}";
inline constexpr std::string_view kMountPoint      = "${escapeCppString(config.usbMountPoint)}";
inline constexpr std::string_view kWiiUGamesDir    = "/wiiu/games";
inline constexpr std::string_view kWiiUWuaDir      = "/wiiu/roms";
inline constexpr std::string_view kWiiWbfsDir      = "/wbfs";
inline constexpr std::string_view kWiiIsoDir       = "/games";
inline constexpr std::string_view kPatchMode       = "${escapeCppString(config.fat32PatchMode)}";
inline constexpr std::string_view kVwiiForwarderId = "${escapeCppString(fwdId)}";
inline constexpr std::string_view kVwiiLoaderName  = "${escapeCppString(config.vwiiLoaderName)}";
inline constexpr std::string_view kVideoMode       = "${escapeCppString(config.videoMode)}";
inline constexpr std::string_view kLanguage        = "${escapeCppString(config.language)}";

// Limite physique FAT32 (2^32 - 1 octets) et decoupage WBFS aligne 32 Kio
inline constexpr std::uint64_t kFat32MaxFileBytes  = 4294967295ULL;
inline constexpr std::uint64_t kWbfsSplitBytes     = ${splitBoundary}ULL;
inline constexpr std::uint32_t kClusterSizeKb      = ${config.clusterSizeKb};

inline constexpr bool kGamepadMirror  = ${config.gamepadMirror ? 'true' : 'false'};
inline constexpr bool kAutoBootLast   = ${config.autoBootLast ? 'true' : 'false'};
inline constexpr bool kEnableDebugLog = ${config.enableDebugLog ? 'true' : 'false'};

} // namespace fatloader::config
`;

  const fat32ScannerHpp = `#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace fatloader::fs {

enum class Platform {
    WiiU,
    Wii,
};

enum class GameFormat {
    LoadiineFolder, // code/*.rpx + content/ + meta/meta.xml
    WuaArchive,     // .wua (verifie <= 4 Gio - 1 o)
    Wbfs,           // .wbfs (+ .wbf1, .wbf2 si > 4 Gio)
    Iso,            // .iso (avertissement decoupage si > 4 Gio)
};

enum class Fat32Status {
    Ready,
    SplitRequired,
    Incompatible,
};

struct GameEntry {
    std::string title;
    std::string titleId;
    Platform platform;
    GameFormat format;
    std::string rootPath;
    std::uint64_t totalBytes = 0;
    std::uint64_t largestFileBytes = 0;
    std::vector<std::string> parts;
    Fat32Status status = Fat32Status::Ready;
};

class Fat32Scanner {
public:
    explicit Fat32Scanner(std::string mountPoint);

    bool isMountAccessible() const;
    std::vector<GameEntry> scanAll();

private:
    std::string mountPoint_;

    void scanWiiULoadiine(std::vector<GameEntry>& out);
    void scanWiiUWua(std::vector<GameEntry>& out);
    void scanWiiWbfs(std::vector<GameEntry>& out);
    void scanWiiIso(std::vector<GameEntry>& out);

    static Fat32Status evaluateFat32Safety(GameFormat format,
                                           std::uint64_t largestFileBytes,
                                           std::size_t partCount);
    static std::string extractBracketId(const std::string& name);
};

} // namespace fatloader::fs
`;

  const fat32ScannerCpp = `#include "fat32_scanner.hpp"
#include "config/loader_config.hpp"

#include <algorithm>
#include <filesystem>
#include <system_error>

namespace fs_std = std::filesystem;

namespace fatloader::fs {

Fat32Scanner::Fat32Scanner(std::string mountPoint)
    : mountPoint_(std::move(mountPoint)) {}

bool Fat32Scanner::isMountAccessible() const {
    std::error_code ec;
    return fs_std::exists(mountPoint_, ec) && fs_std::is_directory(mountPoint_, ec);
}

std::vector<GameEntry> Fat32Scanner::scanAll() {
    std::vector<GameEntry> games;
    if (!isMountAccessible()) {
        return games;
    }

    scanWiiULoadiine(games);
    scanWiiUWua(games);
    scanWiiWbfs(games);
    scanWiiIso(games);

    std::sort(games.begin(), games.end(), [](const GameEntry& a, const GameEntry& b) {
        return a.title < b.title;
    });
    return games;
}

void Fat32Scanner::scanWiiULoadiine(std::vector<GameEntry>& out) {
    const fs_std::path base = fs_std::path(mountPoint_) / std::string(config::kWiiUGamesDir.substr(1));
    std::error_code ec;
    if (!fs_std::exists(base, ec)) return;

    for (const auto& dir : fs_std::directory_iterator(base, ec)) {
        if (!dir.is_directory(ec)) continue;
        const fs_std::path codeDir = dir.path() / "code";
        const fs_std::path metaXml = dir.path() / "meta" / "meta.xml";
        if (!fs_std::exists(codeDir, ec) || !fs_std::exists(metaXml, ec)) continue;

        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::LoadiineFolder;
        entry.title = dir.path().filename().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = codeDir.string();

        for (const auto& f : fs_std::recursive_directory_iterator(dir.path(), ec)) {
            if (!f.is_regular_file(ec)) continue;
            const auto sz = f.file_size(ec);
            entry.totalBytes += sz;
            entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
            if (f.path().extension() == ".rpx") {
                entry.parts.push_back(f.path().filename().string());
            }
        }

        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, entry.parts.size());
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiUWua(std::vector<GameEntry>& out) {
    const fs_std::path base = fs_std::path(mountPoint_) / std::string(config::kWiiUWuaDir.substr(1));
    std::error_code ec;
    if (!fs_std::exists(base, ec)) return;

    for (const auto& f : fs_std::directory_iterator(base, ec)) {
        if (!f.is_regular_file(ec) || f.path().extension() != ".wua") continue;
        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::WuaArchive;
        entry.title = f.path().stem().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = f.path().string();
        entry.totalBytes = f.file_size(ec);
        entry.largestFileBytes = entry.totalBytes;
        entry.parts.push_back(f.path().filename().string());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, 1);
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiWbfs(std::vector<GameEntry>& out) {
    const fs_std::path base = fs_std::path(mountPoint_) / std::string(config::kWiiWbfsDir.substr(1));
    std::error_code ec;
    if (!fs_std::exists(base, ec)) return;

    for (const auto& dir : fs_std::directory_iterator(base, ec)) {
        if (!dir.is_directory(ec)) continue;
        GameEntry entry;
        entry.platform = Platform::Wii;
        entry.format = GameFormat::Wbfs;
        entry.title = dir.path().filename().string();
        entry.titleId = extractBracketId(entry.title);

        for (const auto& f : fs_std::directory_iterator(dir.path(), ec)) {
            if (!f.is_regular_file(ec)) continue;
            const auto ext = f.path().extension().string();
            if (ext == ".wbfs" || (ext.size() == 5 && ext.rfind(".wbf", 0) == 0)) {
                const auto sz = f.file_size(ec);
                entry.totalBytes += sz;
                entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
                entry.parts.push_back(f.path().filename().string());
                if (ext == ".wbfs") {
                    entry.rootPath = f.path().string();
                }
            }
        }

        if (!entry.parts.empty()) {
            std::sort(entry.parts.begin(), entry.parts.end());
            entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, entry.parts.size());
            out.push_back(std::move(entry));
        }
    }
}

void Fat32Scanner::scanWiiIso(std::vector<GameEntry>& out) {
    const fs_std::path base = fs_std::path(mountPoint_) / std::string(config::kWiiIsoDir.substr(1));
    std::error_code ec;
    if (!fs_std::exists(base, ec)) return;

    for (const auto& f : fs_std::recursive_directory_iterator(base, ec)) {
        if (!f.is_regular_file(ec) || f.path().extension() != ".iso") continue;
        GameEntry entry;
        entry.platform = Platform::Wii;
        entry.format = GameFormat::Iso;
        entry.title = f.path().parent_path().filename().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = f.path().string();
        entry.totalBytes = f.file_size(ec);
        entry.largestFileBytes = entry.totalBytes;
        entry.parts.push_back(f.path().filename().string());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, 1);
        out.push_back(std::move(entry));
    }
}

Fat32Status Fat32Scanner::evaluateFat32Safety(GameFormat format,
                                              std::uint64_t largestFileBytes,
                                              std::size_t partCount) {
    if (largestFileBytes <= config::kFat32MaxFileBytes) {
        return Fat32Status::Ready;
    }
    if (format == GameFormat::Wbfs && partCount > 1) {
        return Fat32Status::Ready;
    }
    if (format == GameFormat::LoadiineFolder) {
        return Fat32Status::Incompatible;
    }
    return Fat32Status::SplitRequired;
}

std::string Fat32Scanner::extractBracketId(const std::string& name) {
    const auto open = name.find('[');
    const auto close = name.find(']', open == std::string::npos ? 0 : open);
    if (open != std::string::npos && close != std::string::npos && close > open + 1) {
        return name.substr(open + 1, close - open - 1);
    }
    return "UNKN00";
}

} // namespace fatloader::fs
`;

  const titleLauncherHpp = `#pragma once
#include "fs/fat32_scanner.hpp"
#include <string>

namespace fatloader::launcher {

struct LaunchResult {
    bool ok = false;
    std::string message;
};

/**
 * Orchestre le lancement selon la plateforme cible :
 * - Wii U (Loadiine / redirection RPX) : prepare le montage FAT32 et relaunch via sysapp
 * - Wii (WBFS / ISO sur FAT32) : bascule vers vWii et le forwarder configure (${fwdId})
 */
LaunchResult launchGame(const fs::GameEntry& game);

/** Bascule proprement vers le mode vWii via SYSSwitchToSync */
LaunchResult launchVwiiForwarder(const std::string& forwarderId4);

} // namespace fatloader::launcher
`;

  const titleLauncherCpp = `#include "title_launcher.hpp"
#include "config/loader_config.hpp"

#include <sysapp/launch.h>
#include <sysapp/title.h>
#include <coreinit/mcp.h>
#include <cstring>

namespace fatloader::launcher {

namespace {

std::uint64_t makeVwiiChannelTitleId(const std::string& id4) {
    // Title ID vWii de chaine forwarder : 0x00010001XXXXXXXX
    std::uint32_t low = 0;
    for (std::size_t i = 0; i < 4; ++i) {
        const unsigned char ch = i < id4.size() ? static_cast<unsigned char>(id4[i]) : 'U';
        low = (low << 8) | ch;
    }
    return 0x0001000100000000ULL | static_cast<std::uint64_t>(low);
}

} // namespace

LaunchResult launchVwiiForwarder(const std::string& forwarderId4) {
    if (forwarderId4.size() != 4) {
        return {false, "Identifiant de forwarder vWii invalide (4 caracteres requis, ex. UNEO)."};
    }

    const std::uint64_t vwiiTid = makeVwiiChannelTitleId(forwarderId4);
    // Note : sur materiel reel sous Aroma/Tiramisu, VERIFIEZ que le forwarder
    // (${escapeCppString(config.vwiiLoaderName)}) et cIOS d2x v11 sont installes en vWii.
    _SYSLaunchTitleWithStdArgsInNoSplash(vwiiTid, nullptr);
    return {true, "Transition vers vWii initiee (" + forwarderId4 + ")."};
}

LaunchResult launchGame(const fs::GameEntry& game) {
    if (game.status == fs::Fat32Status::Incompatible) {
        return {false, "Fichier > 4 Gio incompatible avec FAT32. Reconvertissez ce titre."};
    }
    if (game.status == fs::Fat32Status::SplitRequired) {
        return {false, "Decoupage FAT32 requis avant le lancement (limite 4 294 967 295 o)."};
    }

    if (game.platform == fs::Platform::Wii) {
        return launchVwiiForwarder(std::string(config::kVwiiForwarderId));
    }

    // Wii U : mode ${escapeCppString(config.fat32PatchMode)}
    // L'integration finale requiert le hook FS du plugin actif (Loadiine/Mocha/USB-FAT32)
    // afin de rediriger /vol/content et /vol/code vers game.rootPath.
    return {
        true,
        "Chemin Wii U prepare : " + game.rootPath +
            " (verifiez que " + std::string(config::kPatchMode) + " est actif)."
    };
}

} // namespace fatloader::launcher
`;

  const gamepadUiHpp = `#pragma once
#include "fs/fat32_scanner.hpp"
#include <vector>

namespace fatloader::ui {

enum class PlatformFilter {
    All,
    WiiU,
    Wii,
};

struct UiState {
    std::vector<fs::GameEntry> games;
    PlatformFilter filter = PlatformFilter::All;
    std::size_t selectedIndex = 0;
    std::string statusMessage;
};

void renderFrame(const UiState& state);

} // namespace fatloader::ui
`;

  const gamepadUiCpp = `#include "gamepad_ui.hpp"
#include "config/loader_config.hpp"

#include <coreinit/screen.h>
#include <cstdio>
#include <string>

namespace fatloader::ui {

namespace {

const char* formatStatus(fs::Fat32Status status) {
    switch (status) {
        case fs::Fat32Status::Ready:         return "[PRET]";
        case fs::Fat32Status::SplitRequired: return "[SPLIT 4G]";
        case fs::Fat32Status::Incompatible:  return "[INCOMP]";
    }
    return "[?]";
}

void drawConsoleLine(OSScreenID screen, int row, const char* text) {
    OSScreenPutFontEx(screen, 0, row, text);
}

} // namespace

void renderFrame(const UiState& state) {
    OSScreenClearBufferEx(SCREEN_TV, 0x0F172A00);
    OSScreenClearBufferEx(SCREEN_DRC, 0x0F172A00);

    const std::string header = "FATLoader U v" + std::string(config::kSimVer) +
                               " | USB FAT32 (" + std::string(config::kMountPoint) + ")";
    drawConsoleLine(SCREEN_TV, 0, header.c_str());
    drawConsoleLine(SCREEN_DRC, 0, header.c_str());

    const char* controls = "[A] Lancer  [X] Filtre Tous/WiiU/Wii  [Y] Rescan USB  [HOME] Quitter";
    drawConsoleLine(SCREEN_TV, 1, controls);
    drawConsoleLine(SCREEN_DRC, 1, controls);

    int row = 3;
    std::size_t idx = 0;
    for (const auto& game : state.games) {
        if (state.filter == PlatformFilter::WiiU && game.platform != fs::Platform::WiiU) continue;
        if (state.filter == PlatformFilter::Wii && game.platform != fs::Platform::Wii) continue;

        const bool selected = (idx == state.selectedIndex);
        char line[128];
        std::snprintf(
            line,
            sizeof(line),
            "%s %-5s %-30.30s [%s] %s",
            selected ? ">" : " ",
            game.platform == fs::Platform::WiiU ? "Wii U" : "Wii  ",
            game.title.c_str(),
            game.titleId.c_str(),
            formatStatus(game.status)
        );
        drawConsoleLine(SCREEN_TV, row, line);
        if constexpr (config::kGamepadMirror) {
            drawConsoleLine(SCREEN_DRC, row, line);
        }
        ++row;
        ++idx;
        if (row > 14) break;
    }

    if (state.games.empty()) {
        drawConsoleLine(SCREEN_TV, 4, "Aucun jeu detecte sur usb:/wiiu/games ou usb:/wbfs.");
        drawConsoleLine(SCREEN_DRC, 4, "Verifiez le formatage FAT32 MBR et le cable Y USB.");
    }

    if (!state.statusMessage.empty()) {
        drawConsoleLine(SCREEN_TV, 16, state.statusMessage.c_str());
        drawConsoleLine(SCREEN_DRC, 16, state.statusMessage.c_str());
    }

    OSScreenFlipBuffersEx(SCREEN_TV);
    OSScreenFlipBuffersEx(SCREEN_DRC);
}

} // namespace fatloader::ui
`;

  const mainCpp = `#include "config/loader_config.hpp"
#include "fs/fat32_scanner.hpp"
#include "launcher/title_launcher.hpp"
#include "ui/gamepad_ui.hpp"

#include <coreinit/screen.h>
#include <coreinit/cache.h>
#include <vpad/input.h>
#include <whb/proc.h>
#include <whb/log.h>
#include <whb/log_console.h>
#include <cstdlib>

int main() {
    WHBProcInit();

    OSScreenInit();
    const std::size_t tvSize  = OSScreenGetBufferSizeEx(SCREEN_TV);
    const std::size_t drcSize = OSScreenGetBufferSizeEx(SCREEN_DRC);
    void* tvBuf  = std::aligned_alloc(0x100, tvSize);
    void* drcBuf = std::aligned_alloc(0x100, drcSize);
    OSScreenSetBufferEx(SCREEN_TV, tvBuf);
    OSScreenSetBufferEx(SCREEN_DRC, drcBuf);
    OSScreenEnableEx(SCREEN_TV, true);
    OSScreenEnableEx(SCREEN_DRC, true);

    fatloader::fs::Fat32Scanner scanner(std::string(fatloader::config::kMountPoint));
    fatloader::ui::UiState state;
    state.games = scanner.scanAll();
    state.statusMessage = scanner.isMountAccessible()
        ? "Peripherique FAT32 monte."
        : "Aucun peripherique USB detecte sur " + std::string(fatloader::config::kMountPoint);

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
            } else if (vpadStatus.trigger & VPAD_BUTTON_A && !state.games.empty()) {
                const auto res = fatloader::launcher::launchGame(state.games[state.selectedIndex]);
                state.statusMessage = res.message;
            }
        }

        fatloader::ui::renderFrame(state);
    }

    OSScreenShutdown();
    std::free(tvBuf);
    std::free(drcBuf);
    WHBProcShutdown();
    return 0;
}
`;

  const metaXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<app version="1">
  <name>FATLoader U</name>
  <coder>FATLoader U</coder>
  <version>${escapeXml(simver.version)}</version>
  <release_date>20261220120000</release_date>
  <short_description>Lanceur Wii U / vWii sur FAT32</short_description>
  <long_description>Lance vos jeux Wii U (Loadiine / redirection) et Wii (.wbfs decoupe 4 Gio via vWii ${escapeXml(fwdId)}) depuis un disque USB externe formate en FAT32. Environnement cible : ${escapeXml(config.environment)}.</long_description>
  <category>loader</category>
</app>
`;

  const dockerfile = `FROM devkitpro/devkitppc:latest

WORKDIR /project
COPY . /project

RUN mkdir -p build && cd build && \\
    /opt/devkitpro/portlibs/wiiu/bin/powerpc-eabi-cmake .. || cmake -DCMAKE_TOOLCHAIN_FILE=/opt/devkitpro/cmake/WiiU.cmake .. && \\
    make -j$(nproc)
`;

  const buildSh = `#!/usr/bin/env bash
set -euo pipefail

echo "=== Compilation FATLoader U v${simver.version} (${config.environment}) ==="
if ! command -v docker >/dev/null 2>&1; then
  echo "Docker introuvable. Utilisez devkitPPC localement : make"
  exit 1
fi

docker run --rm -v "$(pwd)":/project -w /project devkitpro/devkitppc:latest bash -lc '
  set -e
  make clean && make
  ls -lh ${targetArtifact}
'
echo "Copiez ${targetArtifact} dans sd:/wiiu/apps/fatloader_u/"
`;

  const readmeMd = `# FATLoader U v${simver.version} (${simver.stageLabel})

Lanceur homebrew Wii U / vWii conçu pour lire des jeux depuis un périphérique USB externe formaté en **FAT32**.

## Compilation en 1 commande (Docker + devkitPPC)
\`\`\`bash
chmod +x build.sh
./build.sh
\`\`\`

Artefact généré : \`${targetArtifact}\`

## Installation sur carte SD
1. Copiez \`${targetArtifact}\` dans \`sd:/wiiu/apps/fatloader_u/${targetArtifact}\`
2. Copiez \`config.ini\` dans \`sd:/wiiu/apps/fatloader_u/config.ini\`
3. Sur le disque USB **FAT32 (MBR, clusters ${config.clusterSizeKb} Kio)** :
   - Jeux Wii U : \`usb:/wiiu/games/Titre [ID6]/code|content|meta\`
   - Jeux Wii : \`usb:/wbfs/Titre [ID6]/ID6.wbfs\` (+ \`.wbf1\` si > 4 Gio)

## Rappels matériels indispensables
- **Câble Y USB** obligatoire pour les disques durs mécaniques (les ports Wii U fournissent 500 mA).
- **Système FAT32** : aucun fichier individuel ne peut dépasser \`4 294 967 295\` octets (4 Gio − 1 octet).
- **Jeux Wii** : nécessite \`cIOS d2x v11\` en mode vWii et le forwarder \`${fwdId}\` (${config.vwiiLoaderName}).
- **Jeux Wii U** : mode configuré sur \`${config.fat32PatchMode}\`.

## Auto-évaluation SimVer
${simver.rationale}
`;

  return [
    { path: 'README.md', language: 'md', description: 'Guide de compilation et installation SD/USB', content: readmeMd },
    { path: 'VERSION', language: 'txt', description: 'Numéro SimVer auto-évalué', content: `${simver.version}\n` },
    { path: 'CHANGELOG.md', language: 'md', description: 'Journal des versions généré par SimVer', content: simver.changelogMarkdown },
    { path: 'config.ini', language: 'ini', description: 'Configuration runtime synchronisée avec l’UI', content: configIni },
    { path: 'CMakeLists.txt', language: 'cmake', description: 'Configuration CMake pour WUT / Aroma', content: cmakeLists },
    { path: 'Makefile', language: 'makefile', description: 'Compilation directe devkitPPC', content: makefile },
    { path: 'src/main.cpp', language: 'cpp', description: 'Boucle principale WHBProc, VPAD et écran double', content: mainCpp },
    { path: 'src/config/loader_config.hpp', language: 'cpp', description: 'Constantes générées depuis vos réglages', content: loaderConfigHpp },
    { path: 'src/fs/fat32_scanner.hpp', language: 'cpp', description: 'Déclaration du scanner FAT32 Wii / Wii U', content: fat32ScannerHpp },
    { path: 'src/fs/fat32_scanner.cpp', language: 'cpp', description: 'Scanner Loadiine, .wua, .wbfs/.wbf1 et .iso', content: fat32ScannerCpp },
    { path: 'src/launcher/title_launcher.hpp', language: 'cpp', description: 'Interface de lancement Wii U & vWii', content: titleLauncherHpp },
    { path: 'src/launcher/title_launcher.cpp', language: 'cpp', description: 'Passage vWii UNEO et préparation Loadiine', content: titleLauncherCpp },
    { path: 'src/ui/gamepad_ui.hpp', language: 'cpp', description: 'Structure d’état UI GamePad / TV', content: gamepadUiHpp },
    { path: 'src/ui/gamepad_ui.cpp', language: 'cpp', description: 'Rendu OSScreen double écran TV + GamePad', content: gamepadUiCpp },
    { path: 'meta/meta.xml', language: 'xml', description: 'Métadonnées Homebrew Launcher', content: metaXml },
    { path: 'Dockerfile', language: 'dockerfile', description: 'Environnement de build devkitpro/devkitppc', content: dockerfile },
    { path: 'build.sh', language: 'sh', description: 'Script de compilation automatique Docker', content: buildSh },
  ];
}
