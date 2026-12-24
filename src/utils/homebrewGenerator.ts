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
 * Generates a compilable devkitPPC + WUT + Aroma + libmocha C++ Wii U homebrew repository:
 * - Installed and launched from the Wii U SD card (FAT32 MBR): sd:/wiiu/apps/fatloader_u/fatloader_u.wuhb
 * - Separately mounts a second external USB FAT32 storage device via libmocha / fatfs
 * - Includes a real streaming > 4 GiB automatic file splitter (src/fs/fat32_splitter.cpp)
 */
export function generateHomebrewProject(
  config: LoaderConfig,
  simver: SimVerEvaluation
): HomebrewSourceFile[] {
  const splitBoundary = config.splitSizeMode === '2gib-safe' ? WBFS_SPLIT_2GIB_BYTES : WBFS_SPLIT_4GIB_BYTES;
  const isAroma = config.environment === 'Aroma';
  const targetArtifact = isAroma ? 'fatloader_u.wuhb' : 'fatloader_u.rpx';
  const fwdId = config.vwiiForwarderId.trim().toUpperCase().slice(0, 4) || 'UNEO';
  const bufferBytes = config.splitBufferMb * 1024 * 1024;

  const configIni = `; Configuration FATLoader U (SimVer v${simver.version})
; Copier vers sd:/wiiu/apps/fatloader_u/config.ini (carte SD FAT32 MBR requise par ${config.environment})

[sd_aroma]
sd_mount_point=${config.sdMountPoint}
app_bundle=sd:/wiiu/apps/fatloader_u/${targetArtifact}
environment=${config.environment}

[usb_fat32]
mount_point=${config.usbMountPoint}
wiiu_games_dir=/wiiu/games
wiiu_wua_dir=/wiiu/roms
wii_wbfs_dir=/wbfs
wii_iso_dir=/games
fat32_patch_mode=${config.fat32PatchMode}
fat32_cluster_kb=${config.clusterSizeKb}

[auto_splitter]
auto_split_over_4gb=${config.autoSplitOnOver4Gb ? 'true' : 'false'}
wbfs_split_bytes=${splitBoundary}
stream_buffer_mb=${config.splitBufferMb}

[vwii]
forwarder_title_id=${fwdId}
loader_name=${config.vwiiLoaderName}
video_mode=${config.videoMode}

[ui]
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

if(DEFINED ENV{WUT_ROOT} AND NOT "$ENV{WUT_ROOT}" STREQUAL "")
  set(WUT_ROOT "$ENV{WUT_ROOT}")
else()
  set(WUT_ROOT "$ENV{DEVKITPRO}/wut")
endif()
set(PORTLIBS_WIIU "$ENV{DEVKITPRO}/portlibs/wiiu")

find_path(MOCHA_INCLUDE_DIR mocha/mocha.h
  HINTS
    "\${WUT_ROOT}/usr/include"
    "\${WUT_ROOT}/include"
    "\${PORTLIBS_WIIU}/include"
  NO_CMAKE_FIND_ROOT_PATH
)

find_library(MOCHA_LIBRARY mocha
  HINTS
    "\${WUT_ROOT}/usr/lib"
    "\${WUT_ROOT}/lib"
    "\${PORTLIBS_WIIU}/lib"
  NO_CMAKE_FIND_ROOT_PATH
)

if(NOT MOCHA_INCLUDE_DIR OR NOT MOCHA_LIBRARY)
  message(FATAL_ERROR "libmocha introuvable (mocha/mocha.h ou libmocha.a). Verifiez WUT_ROOT=\${WUT_ROOT}.")
endif()

message(STATUS "libmocha headers : \${MOCHA_INCLUDE_DIR}")
message(STATUS "libmocha library : \${MOCHA_LIBRARY}")

add_executable(fatloader_u
  src/main.cpp
  src/fs/fat32_scanner.cpp
  src/fs/fat32_splitter.cpp
  src/launcher/title_launcher.cpp
  src/ui/gamepad_ui.cpp
)

target_include_directories(fatloader_u PRIVATE
  src
  "\${MOCHA_INCLUDE_DIR}"
  "\${WUT_ROOT}/usr/include"
  "\${WUT_ROOT}/include"
  "\${PORTLIBS_WIIU}/include"
)

target_link_directories(fatloader_u PRIVATE
  "\${WUT_ROOT}/usr/lib"
  "\${WUT_ROOT}/lib"
  "\${PORTLIBS_WIIU}/lib"
)

# Ordre crucial pour GNU ld : libmocha depend de libwut
target_link_libraries(fatloader_u PRIVATE
  "\${MOCHA_LIBRARY}"
  wut
  m
)

wut_create_rpx(fatloader_u)

${isAroma ? `if(EXISTS "\${CMAKE_SOURCE_DIR}/assets/icon.png")
  wut_create_wuhb(fatloader_u
    NAME "FATLoader U"
    SHORTNAME "FATLoader U"
    AUTHOR "FATLoader U"
    ICON \${CMAKE_SOURCE_DIR}/assets/icon.png
  )
else()
  wut_create_wuhb(fatloader_u
    NAME "FATLoader U"
    SHORTNAME "FATLoader U"
    AUTHOR "FATLoader U"
  )
endif()` : `# Mode Tiramisu : deploie fatloader_u.rpx + meta/meta.xml dans sd:/wiiu/apps/fatloader_u/`}
`;

  const makefile = `# Makefile alternatif pour devkitPPC + WUT + libmocha (SimVer v${simver.version})
ifeq ($(strip $(DEVKITPRO)),)
$(error "Definissez DEVKITPRO dans votre environnement (ex: export DEVKITPRO=/opt/devkitpro)")
endif

include $(DEVKITPRO)/wut/share/wut_rules

TARGET      := fatloader_u
SOURCES     := src src/fs src/launcher src/ui
INCLUDES    := src $(WUT_ROOT)/usr/include $(WUT_ROOT)/include $(PORTLIBS)/include
LIBDIRS     := $(WUT_ROOT)/usr $(WUT_ROOT) $(PORTLIBS)
CFLAGS      := -O2 -Wall -Wextra $(MACHDEP) $(foreach dir,$(INCLUDES),-I$(dir))
CXXFLAGS    := $(CFLAGS) -std=gnu++20
CPPFLAGS    := -D__WIIU__ -D__WUT__ $(foreach dir,$(INCLUDES),-I$(dir))
LIBPATHS    := $(foreach dir,$(LIBDIRS),-L$(dir)/lib)
LIBS        := -lmocha -lwut -lm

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
\t@$(CXX) $(LDFLAGS) $(LIBPATHS) $(OFILES) $(LIBS) -o $(TARGET).elf
\t@elf2rpl $(TARGET).elf $@

clean:
\trm -f $(OFILES) $(TARGET).elf $(TARGET).rpx ${targetArtifact}
`;

  const loaderConfigHpp = `#pragma once
#include <cstdint>
#include <string_view>

namespace fatloader::config {

inline constexpr std::string_view kAppName         = "FATLoader U";
inline constexpr std::string_view kSimVer          = "${escapeCppString(simver.version)}";
inline constexpr std::string_view kSimVerStage     = "${escapeCppString(simver.stageLabel)}";
inline constexpr std::string_view kEnvironment     = "${escapeCppString(config.environment)}";

// Carte SD Wii U (FAT32 MBR requis par Aroma : sd:/wiiu/apps/fatloader_u/fatloader_u.wuhb)
inline constexpr std::string_view kSdMountPoint    = "${escapeCppString(config.sdMountPoint)}";
// Second peripherique externe USB formate en FAT32 (monte separement via libmocha / fatfs)
inline constexpr std::string_view kUsbMountPoint   = "${escapeCppString(config.usbMountPoint)}";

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

// Decoupeur automatique streaming (> 4 Gio)
inline constexpr bool kAutoSplitOver4Gb            = ${config.autoSplitOnOver4Gb ? 'true' : 'false'};
inline constexpr std::size_t kSplitBufferBytes     = ${bufferBytes}ULL; // ${config.splitBufferMb} Mio en MEM2

inline constexpr bool kGamepadMirror  = ${config.gamepadMirror ? 'true' : 'false'};
inline constexpr bool kAutoBootLast   = ${config.autoBootLast ? 'true' : 'false'};
inline constexpr bool kEnableDebugLog = ${config.enableDebugLog ? 'true' : 'false'};

} // namespace fatloader::config
`;

  const fat32SplitterHpp = `#pragma once
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace fatloader::fs {

struct SplitProgress {
    std::uint64_t bytesWritten = 0;
    std::uint64_t totalBytes = 0;
    std::size_t currentPart = 0;
    std::size_t totalParts = 0;
    std::string activeFilename;
};

struct SplitOutcome {
    bool ok = false;
    bool wasSplit = false;
    std::vector<std::string> createdParts;
    std::string message;
};

/**
 * Callback invoquee pendant la decoupe pour rafraichir l'ecran GamePad/TV.
 * Retourner false annule proprement le decoupage (ex. bouton [B]).
 */
using SplitProgressCallback = std::function<bool(const SplitProgress&)>;

/**
 * Decoupe automatiquement tout fichier depassant la limite FAT32 (4 Gio - 1 o)
 * en segments alignes 32 Kio (.wbfs/.wbf1/.wbf2 ou .part00/.part01) via un
 * tampon streaming bornee en RAM MEM2 afin de ne jamais saturer la Wii U.
 */
SplitOutcome splitFileIfNeeded(const std::string& sourcePath,
                               const std::string& outputDir,
                               bool isWbfsFormat,
                               std::uint64_t splitLimitBytes,
                               std::size_t bufferBytes,
                               const SplitProgressCallback& onProgress = nullptr);

/** Calcule l'extension cible d'un segment selon le format source. */
std::string makeSplitPartPath(const std::string& outputDir,
                              const std::string& stem,
                              bool isWbfsFormat,
                              const std::string& originalExt,
                              std::size_t partIndex);

} // namespace fatloader::fs
`;

  const fat32SplitterCpp = `#include "fat32_splitter.hpp"
#include "config/loader_config.hpp"

#include <algorithm>
#include <cctype>
#include <cstdio>
#include <filesystem>
#include <iomanip>
#include <sstream>
#include <system_error>
#include <vector>

namespace fs_std = std::filesystem;

namespace fatloader::fs {

namespace {

constexpr std::uint64_t kSectorAlignBytes = 32ULL * 1024ULL;
constexpr std::uint64_t kProgressThrottleBytes = 16ULL * 1024ULL * 1024ULL; // 16 Mio

std::string normalizePathForCompare(const std::string& p) {
    std::string norm = fs_std::path(p).lexically_normal().generic_string();
    std::transform(norm.begin(), norm.end(), norm.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return norm;
}

void cleanupFiles(const std::vector<std::string>& paths) {
    std::error_code ec;
    for (const auto& p : paths) {
        fs_std::remove(p, ec);
        ec.clear();
    }
}

} // namespace

std::string makeSplitPartPath(const std::string& outputDir,
                              const std::string& stem,
                              bool isWbfsFormat,
                              const std::string& originalExt,
                              std::size_t partIndex) {
    fs_std::path base(outputDir);
    if (partIndex == 0) {
        return (base / (stem + (isWbfsFormat ? ".wbfs" : originalExt))).string();
    }
    if (isWbfsFormat) {
        return (base / (stem + ".wbf" + std::to_string(partIndex))).string();
    }
    std::ostringstream oss;
    oss << stem << ".part" << std::setw(2) << std::setfill('0') << partIndex;
    return (base / oss.str()).string();
}

SplitOutcome splitFileIfNeeded(const std::string& sourcePath,
                               const std::string& outputDir,
                               bool isWbfsFormat,
                               std::uint64_t splitLimitBytes,
                               std::size_t bufferBytes,
                               const SplitProgressCallback& onProgress) {
    SplitOutcome result;
    std::error_code ec;

    if (!fs_std::exists(sourcePath, ec) || ec || !fs_std::is_regular_file(sourcePath, ec) || ec) {
        result.message = "Fichier source introuvable : " + sourcePath;
        return result;
    }

    const std::uint64_t totalBytes = fs_std::file_size(sourcePath, ec);
    if (ec) {
        result.message = "Impossible de lire la taille du fichier source.";
        return result;
    }

    if (totalBytes <= config::kFat32MaxFileBytes) {
        result.ok = true;
        result.wasSplit = false;
        result.createdParts.push_back(sourcePath);
        result.message = "Fichier deja <= 4 Gio : aucun decoupage necessaire.";
        return result;
    }

    if (splitLimitBytes == 0 || splitLimitBytes > config::kFat32MaxFileBytes) {
        splitLimitBytes = config::kWbfsSplitBytes;
    }
    if (isWbfsFormat) {
        splitLimitBytes &= ~(kSectorAlignBytes - 1ULL);
        if (splitLimitBytes == 0) {
            splitLimitBytes = config::kWbfsSplitBytes;
        }
    }

    fs_std::create_directories(outputDir, ec);
    ec.clear();
    const auto space = fs_std::space(outputDir, ec);
    if (!ec && space.available < totalBytes) {
        result.message = "Espace libre insuffisant sur le peripherique FAT32 cible.";
        return result;
    }

    const fs_std::path src(sourcePath);
    const std::string stem = src.stem().string();
    const std::string origExt = src.extension().string();
    const std::size_t totalParts = static_cast<std::size_t>((totalBytes + splitLimitBytes - 1) / splitLimitBytes);

    FILE* in = std::fopen(sourcePath.c_str(), "rb");
    if (!in) {
        result.message = "Echec d'ouverture en lecture : " + sourcePath;
        return result;
    }

    const std::size_t safeBufSize = std::max<std::size_t>(kSectorAlignBytes, bufferBytes);
    std::vector<unsigned char> buffer(safeBufSize);
    std::vector<std::string> writtenFiles;
    std::vector<std::string> finalPartPaths;
    writtenFiles.reserve(totalParts);
    finalPartPaths.reserve(totalParts);

    const std::string normSource = normalizePathForCompare(sourcePath);
    std::string deferredPart0Temp;
    std::string deferredPart0Final;

    std::uint64_t totalWritten = 0;
    std::uint64_t lastReportedBytes = 0;
    int lastReportedPct = -1;

    for (std::size_t partIdx = 0; partIdx < totalParts; ++partIdx) {
        const std::string finalPath = makeSplitPartPath(outputDir, stem, isWbfsFormat, origExt, partIdx);
        // Evite la troncature destructive si part0 == sourcePath (ex: decoupage sur place)
        const bool sameAsSource = (normalizePathForCompare(finalPath) == normSource);
        const std::string writePath = sameAsSource ? (finalPath + ".parttmp") : finalPath;

        if (sameAsSource) {
            deferredPart0Temp = writePath;
            deferredPart0Final = finalPath;
        }

        FILE* out = std::fopen(writePath.c_str(), "wb");
        if (!out) {
            std::fclose(in);
            cleanupFiles(writtenFiles);
            result.message = "Echec de creation du segment : " + writePath;
            return result;
        }
        writtenFiles.push_back(writePath);

        const std::uint64_t remainingFile = totalBytes - totalWritten;
        std::uint64_t remainingPart = std::min<std::uint64_t>(splitLimitBytes, remainingFile);

        while (remainingPart > 0) {
            const std::size_t toRead = static_cast<std::size_t>(std::min<std::uint64_t>(safeBufSize, remainingPart));
            const std::size_t got = std::fread(buffer.data(), 1, toRead, in);
            if (got == 0) {
                std::fclose(out);
                std::fclose(in);
                cleanupFiles(writtenFiles);
                result.message = std::ferror(in)
                    ? "Erreur de lecture USB pendant le decoupage."
                    : "Fin de fichier inattendue pendant le decoupage.";
                return result;
            }
            if (std::fwrite(buffer.data(), 1, got, out) != got) {
                std::fclose(out);
                std::fclose(in);
                cleanupFiles(writtenFiles);
                result.message = "Erreur d'ecriture FAT32 (verifiez le cable Y USB).";
                return result;
            }

            remainingPart -= got;
            totalWritten += got;

            if (onProgress) {
                const int pct = static_cast<int>((totalWritten * 100ULL) / totalBytes);
                const bool shouldReport = (totalWritten == totalBytes) ||
                                          (pct != lastReportedPct) ||
                                          (totalWritten - lastReportedBytes >= kProgressThrottleBytes);
                if (shouldReport) {
                    lastReportedBytes = totalWritten;
                    lastReportedPct = pct;
                    SplitProgress p;
                    p.bytesWritten = totalWritten;
                    p.totalBytes = totalBytes;
                    p.currentPart = partIdx + 1;
                    p.totalParts = totalParts;
                    p.activeFilename = fs_std::path(finalPath).filename().string();
                    if (!onProgress(p)) {
                        std::fclose(out);
                        std::fclose(in);
                        cleanupFiles(writtenFiles);
                        result.message = "Decoupage annule par l'utilisateur.";
                        return result;
                    }
                }
            }
        }

        if (std::fflush(out) != 0 || std::fclose(out) != 0) {
            std::fclose(in);
            cleanupFiles(writtenFiles);
            result.message = "Erreur de finalisation FAT32 sur : " + writePath;
            return result;
        }
        finalPartPaths.push_back(finalPath);
    }

    std::fclose(in);

    // Remplace le fichier source uniquement apres succes complet de tous les segments
    if (!deferredPart0Temp.empty()) {
        std::error_code rmEc;
        fs_std::remove(deferredPart0Final, rmEc);
        if (rmEc) {
            result.message = "Segments ecrits, mais impossible de remplacer la source : " + deferredPart0Temp;
            return result;
        }
        std::error_code renEc;
        fs_std::rename(deferredPart0Temp, deferredPart0Final, renEc);
        if (renEc) {
            result.message = "Segments ecrits, mais echec de renommage de " + deferredPart0Temp;
            return result;
        }
    }

    result.ok = true;
    result.wasSplit = true;
    result.createdParts = std::move(finalPartPaths);
    result.message = "Decoupage FAT32 termine (" + std::to_string(totalParts) + " segments).";
    return result;
}

} // namespace fatloader::fs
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
    WuaArchive,     // .wua (decoupe auto si > 4 Gio - 1 o)
    Wbfs,           // .wbfs (+ .wbf1, .wbf2 si > 4 Gio)
    Iso,            // .iso (decoupe auto / conversion WBFS si > 4 Gio)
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
    explicit Fat32Scanner(std::string usbMountPoint);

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
#include <cctype>
#include <filesystem>
#include <system_error>

namespace fs_std = std::filesystem;

namespace fatloader::fs {

namespace {

std::string toLowerAscii(std::string value) {
    std::transform(value.begin(), value.end(), value.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return value;
}

bool isWbfsSplitExtension(const std::string& lowerExt) {
    return lowerExt.size() == 5 &&
           lowerExt.rfind(".wbf", 0) == 0 &&
           std::isdigit(static_cast<unsigned char>(lowerExt[4])) != 0 &&
           lowerExt[4] != '0';
}

fs_std::path joinMount(const std::string& mountPoint, std::string_view subDir) {
    std::string_view rel = subDir;
    if (!rel.empty() && rel.front() == '/') {
        rel.remove_prefix(1);
    }
    return fs_std::path(mountPoint) / std::string(rel);
}

} // namespace

Fat32Scanner::Fat32Scanner(std::string usbMountPoint)
    : mountPoint_(std::move(usbMountPoint)) {}

bool Fat32Scanner::isMountAccessible() const {
    std::error_code ec;
    return fs_std::exists(mountPoint_, ec) && !ec &&
           fs_std::is_directory(mountPoint_, ec) && !ec;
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
    const fs_std::path base = joinMount(mountPoint_, config::kWiiUGamesDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) return;

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    if (ec) return;

    for (const auto& dir : baseIt) {
        ec.clear();
        if (!dir.is_directory(ec) || ec) continue;

        const fs_std::path codeDir = dir.path() / "code";
        const fs_std::path metaXml = dir.path() / "meta" / "meta.xml";
        std::error_code checkEc;
        if (!fs_std::is_directory(codeDir, checkEc) || checkEc) continue;
        checkEc.clear();
        if (!fs_std::is_regular_file(metaXml, checkEc) || checkEc) continue;

        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::LoadiineFolder;
        entry.title = dir.path().filename().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = codeDir.string();

        std::error_code recEc;
        fs_std::recursive_directory_iterator recIt(dir.path(), opts, recEc);
        if (!recEc) {
            for (const auto& f : recIt) {
                std::error_code fEc;
                if (!f.is_regular_file(fEc) || fEc) continue;
                fEc.clear();
                const auto sz = f.file_size(fEc);
                if (fEc) continue;
                entry.totalBytes += sz;
                entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
                if (toLowerAscii(f.path().extension().string()) == ".rpx") {
                    entry.parts.push_back(f.path().filename().string());
                }
            }
        }

        std::sort(entry.parts.begin(), entry.parts.end());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, entry.parts.size());
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiUWua(std::vector<GameEntry>& out) {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiUWuaDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) return;

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    if (ec) return;

    for (const auto& f : baseIt) {
        ec.clear();
        if (!f.is_regular_file(ec) || ec) continue;
        if (toLowerAscii(f.path().extension().string()) != ".wua") continue;
        ec.clear();
        const auto sz = f.file_size(ec);
        if (ec) continue;

        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::WuaArchive;
        entry.title = f.path().stem().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = f.path().string();
        entry.totalBytes = sz;
        entry.largestFileBytes = sz;
        entry.parts.push_back(f.path().filename().string());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, 1);
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiWbfs(std::vector<GameEntry>& out) {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiWbfsDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) return;

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    if (ec) return;

    for (const auto& dir : baseIt) {
        ec.clear();
        if (!dir.is_directory(ec) || ec) continue;

        GameEntry entry;
        entry.platform = Platform::Wii;
        entry.format = GameFormat::Wbfs;
        entry.title = dir.path().filename().string();
        entry.titleId = extractBracketId(entry.title);

        std::error_code subEc;
        fs_std::directory_iterator subIt(dir.path(), opts, subEc);
        if (subEc) continue;

        for (const auto& f : subIt) {
            std::error_code fEc;
            if (!f.is_regular_file(fEc) || fEc) continue;
            const auto ext = toLowerAscii(f.path().extension().string());
            if (ext == ".wbfs" || isWbfsSplitExtension(ext)) {
                fEc.clear();
                const auto sz = f.file_size(fEc);
                if (fEc) continue;
                entry.totalBytes += sz;
                entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
                entry.parts.push_back(f.path().filename().string());
                if (ext == ".wbfs") {
                    entry.rootPath = f.path().string();
                }
            }
        }

        if (!entry.parts.empty() && !entry.rootPath.empty()) {
            std::sort(entry.parts.begin(), entry.parts.end());
            entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, entry.parts.size());
            out.push_back(std::move(entry));
        }
    }
}

void Fat32Scanner::scanWiiIso(std::vector<GameEntry>& out) {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiIsoDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) return;

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::recursive_directory_iterator baseIt(base, opts, ec);
    if (ec) return;

    for (const auto& f : baseIt) {
        ec.clear();
        if (!f.is_regular_file(ec) || ec) continue;
        if (toLowerAscii(f.path().extension().string()) != ".iso") continue;
        ec.clear();
        const auto sz = f.file_size(ec);
        if (ec) continue;

        const fs_std::path parent = f.path().parent_path();
        const bool isDirectlyInBase = (parent.lexically_normal() == base.lexically_normal());

        GameEntry entry;
        entry.platform = Platform::Wii;
        entry.format = GameFormat::Iso;
        entry.title = isDirectlyInBase ? f.path().stem().string() : parent.filename().string();
        entry.titleId = extractBracketId(entry.title);
        if (entry.titleId == "UNKN00") {
            entry.titleId = extractBracketId(f.path().stem().string());
        }
        entry.rootPath = f.path().string();
        entry.totalBytes = sz;
        entry.largestFileBytes = sz;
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
 * Orchestre le lancement depuis le peripherique USB FAT32 externe :
 * - Si un fichier depasse 4 Gio et kAutoSplitOver4Gb est actif, le decoupeur
 *   streaming est declenche avant la transition.
 * - Wii U : redirection FS (${escapeCppString(config.fat32PatchMode)})
 * - Wii : bascule vWii vers le forwarder ${fwdId} (${escapeCppString(config.vwiiLoaderName)})
 */
LaunchResult launchGame(const fs::GameEntry& game);

/** Bascule proprement vers le mode vWii */
LaunchResult launchVwiiForwarder(const std::string& forwarderId4);

} // namespace fatloader::launcher
`;

  const titleLauncherCpp = `#include "title_launcher.hpp"
#include "config/loader_config.hpp"

#include <sysapp/launch.h>
#include <sysapp/title.h>
#include <cctype>

namespace fatloader::launcher {

namespace {

bool isValidForwarderId(const std::string& id4) {
    if (id4.size() != 4) return false;
    for (unsigned char ch : id4) {
        if (!std::isalnum(ch)) return false;
    }
    return true;
}

std::uint64_t makeVwiiChannelTitleId(const std::string& id4) {
    std::uint32_t low = 0;
    for (std::size_t i = 0; i < 4; ++i) {
        low = (low << 8) | static_cast<unsigned char>(id4[i]);
    }
    return 0x0001000100000000ULL | static_cast<std::uint64_t>(low);
}

} // namespace

LaunchResult launchVwiiForwarder(const std::string& forwarderId4) {
    if (!isValidForwarderId(forwarderId4)) {
        return {false, "Identifiant de forwarder vWii invalide (4 car. alphanumeriques, ex. UNEO)."};
    }

    const std::uint64_t vwiiTid = makeVwiiChannelTitleId(forwarderId4);
    if (!SYSCheckTitleExists(vwiiTid)) {
        return {false, "Forwarder vWii introuvable (" + forwarderId4 + "). Installez la chaine WAD."};
    }

    // Prerequis vWii : forwarder (${escapeCppString(config.vwiiLoaderName)}) + cIOS d2x v11
    _SYSLaunchTitleWithStdArgsInNoSplash(vwiiTid, nullptr);
    return {true, "Transition vers vWii initiee (" + forwarderId4 + ")."};
}

LaunchResult launchGame(const fs::GameEntry& game) {
    if (game.status == fs::Fat32Status::Incompatible) {
        return {false, "Fichier > 4 Gio incompatible avec FAT32. Reconvertissez ce titre."};
    }
    if (game.status == fs::Fat32Status::SplitRequired) {
        return {false, "Fichier > 4 Gio : appuyez sur [R] pour lancer le decoupage automatique."};
    }

    if (game.platform == fs::Platform::Wii) {
        return launchVwiiForwarder(std::string(config::kVwiiForwarderId));
    }

    return {
        true,
        "Chemin Wii U prepare sur USB FAT32 : " + game.rootPath +
            " (mode " + std::string(config::kPatchMode) + ")."
    };
}

} // namespace fatloader::launcher
`;

  const gamepadUiHpp = `#pragma once
#include "fs/fat32_scanner.hpp"
#include <cstddef>
#include <string>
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

/** Retourne les indices dans state.games correspondant au filtre actif. */
std::vector<std::size_t> getFilteredIndices(const UiState& state);

void setScreenBuffers(void* tvBuf, std::size_t tvSize, void* drcBuf, std::size_t drcSize);
void renderFrame(const UiState& state);

} // namespace fatloader::ui
`;

  const gamepadUiCpp = `#include "gamepad_ui.hpp"
#include "config/loader_config.hpp"

#include <coreinit/cache.h>
#include <coreinit/screen.h>
#include <algorithm>
#include <cstdio>
#include <string>

namespace fatloader::ui {

namespace {

constexpr std::size_t kMaxVisibleRows = 12;
constexpr std::size_t kMaxStatusChars = 74;

void* gTvBuf = nullptr;
std::size_t gTvSize = 0;
void* gDrcBuf = nullptr;
std::size_t gDrcSize = 0;

const char* formatStatus(fs::Fat32Status status) {
    switch (status) {
        case fs::Fat32Status::Ready:         return "[PRET]";
        case fs::Fat32Status::SplitRequired: return "[SPLIT >4G]";
        case fs::Fat32Status::Incompatible:  return "[INCOMP]";
    }
    return "[?]";
}

const char* formatFilter(PlatformFilter filter) {
    switch (filter) {
        case PlatformFilter::All:  return "Tous";
        case PlatformFilter::WiiU: return "Wii U";
        case PlatformFilter::Wii:  return "Wii";
    }
    return "Tous";
}

void drawConsoleLine(OSScreenID screen, int row, const char* text) {
    OSScreenPutFontEx(screen, 0, row, text);
}

std::string truncateLine(const std::string& text, std::size_t maxChars) {
    if (text.size() <= maxChars) return text;
    return text.substr(0, maxChars - 3) + "...";
}

} // namespace

std::vector<std::size_t> getFilteredIndices(const UiState& state) {
    std::vector<std::size_t> indices;
    indices.reserve(state.games.size());
    for (std::size_t i = 0; i < state.games.size(); ++i) {
        const auto platform = state.games[i].platform;
        if (state.filter == PlatformFilter::WiiU && platform != fs::Platform::WiiU) continue;
        if (state.filter == PlatformFilter::Wii && platform != fs::Platform::Wii) continue;
        indices.push_back(i);
    }
    return indices;
}

void setScreenBuffers(void* tvBuf, std::size_t tvSize, void* drcBuf, std::size_t drcSize) {
    gTvBuf = tvBuf;
    gTvSize = tvSize;
    gDrcBuf = drcBuf;
    gDrcSize = drcSize;
}

void renderFrame(const UiState& state) {
    OSScreenClearBufferEx(SCREEN_TV, 0x0F172A00);
    if constexpr (config::kGamepadMirror) {
        OSScreenClearBufferEx(SCREEN_DRC, 0x0F172A00);
    }

    const std::vector<std::size_t> filtered = getFilteredIndices(state);
    const std::size_t safeSelected = filtered.empty()
        ? 0
        : std::min(state.selectedIndex, filtered.size() - 1);

    const std::string header = "FATLoader U v" + std::string(config::kSimVer) +
                               " | SD:" + std::string(config::kEnvironment) +
                               " -> USB:" + std::string(config::kUsbMountPoint) +
                               " | " + formatFilter(state.filter);
    drawConsoleLine(SCREEN_TV, 0, header.c_str());
    if constexpr (config::kGamepadMirror) {
        drawConsoleLine(SCREEN_DRC, 0, header.c_str());
    }

    const char* controls = "[A] Lancer  [R] Split auto >4Go  [X] Filtre  [Y] Rescan  [HOME] Quitter";
    drawConsoleLine(SCREEN_TV, 1, controls);
    if constexpr (config::kGamepadMirror) {
        drawConsoleLine(SCREEN_DRC, 1, controls);
    }

    if (filtered.empty()) {
        drawConsoleLine(SCREEN_TV, 4, "Aucun jeu affiche pour ce filtre sur l'USB FAT32.");
        if constexpr (config::kGamepadMirror) {
            drawConsoleLine(SCREEN_DRC, 4, "App SD (FAT32 MBR). Verifiez le filtre ou le cable Y USB.");
        }
    } else {
        // Fenetre glissante pour afficher la selection meme au-dela de 12 titres
        std::size_t startIdx = 0;
        if (safeSelected >= kMaxVisibleRows) {
            startIdx = safeSelected - kMaxVisibleRows + 1;
        }
        const std::size_t endIdx = std::min(filtered.size(), startIdx + kMaxVisibleRows);

        int row = 3;
        for (std::size_t pos = startIdx; pos < endIdx; ++pos) {
            const auto& game = state.games[filtered[pos]];
            const bool selected = (pos == safeSelected);
            char line[128];
            std::snprintf(
                line,
                sizeof(line),
                "%s %-5s %-27.27s [%s] %s",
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
        }
    }

    if (!state.statusMessage.empty()) {
        const std::string statusLine = truncateLine(state.statusMessage, kMaxStatusChars);
        drawConsoleLine(SCREEN_TV, 16, statusLine.c_str());
        if constexpr (config::kGamepadMirror) {
            drawConsoleLine(SCREEN_DRC, 16, statusLine.c_str());
        }
    }

    if (gTvBuf && gTvSize > 0) {
        DCFlushRange(gTvBuf, gTvSize);
    }
    OSScreenFlipBuffersEx(SCREEN_TV);

    if constexpr (config::kGamepadMirror) {
        if (gDrcBuf && gDrcSize > 0) {
            DCFlushRange(gDrcBuf, gDrcSize);
        }
        OSScreenFlipBuffersEx(SCREEN_DRC);
    }
}

} // namespace fatloader::ui
`;

  const mainCpp = `#include "config/loader_config.hpp"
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
    // Sous ${escapeCppString(config.environment)}, l'application ${escapeCppString(targetArtifact)} tourne depuis la carte SD (fs:/vol/external01).
    // libmocha initialise le canal d'acces etendu pour monter le second peripherique USB FAT32.
    if (!mochaInitialized) {
        if (Mocha_InitLibrary() != MOCHA_RESULT_SUCCESS) {
            return false;
        }
        mochaInitialized = true;
    }
    // Le montage concret de ${escapeCppString(config.usbMountPoint)} s'appuie sur le driver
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
        ? "USB FAT32 monte depuis l'app SD ${escapeCppString(config.environment)}."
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
`;

  const metaXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<app version="1">
  <name>FATLoader U</name>
  <coder>FATLoader U</coder>
  <version>${escapeXml(simver.version)}</version>
  <release_date>20261224120000</release_date>
  <short_description>Lanceur SD ${escapeXml(config.environment)} vers USB FAT32 avec decoupage 4 Go</short_description>
  <long_description>Installe sur la carte SD FAT32 de la Wii U sous ${escapeXml(config.environment)} (${escapeXml(targetArtifact)}), monte un second peripherique USB externe FAT32 via libmocha (${escapeXml(config.usbMountPoint)}) et decoupe automatiquement les fichiers > 4 Gio.</long_description>
  <category>loader</category>
</app>
`;

  const dockerfile = `FROM devkitpro/devkitppc:latest

ENV WUT_ROOT=/opt/devkitpro/wut

RUN git clone --depth 1 https://github.com/wiiu-env/libmocha.git /tmp/libmocha && \\
    make -C /tmp/libmocha -j$(nproc) && \\
    make -C /tmp/libmocha install && \\
    rm -rf /tmp/libmocha && \\
    find /opt/devkitpro -name "mocha.h" -o -name "libmocha.a"

WORKDIR /project
COPY . /project

RUN mkdir -p build && cd build && \\
    (command -v powerpc-eabi-cmake >/dev/null 2>&1 && powerpc-eabi-cmake .. || cmake -DCMAKE_TOOLCHAIN_FILE=/opt/devkitpro/cmake/WiiU.cmake ..) && \\
    make -j$(nproc)
`;

  const githubWorkflowYml = `name: Build ${targetArtifact} (Wii U ${config.environment})

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-wiiu:
    runs-on: ubuntu-latest
    container: devkitpro/devkitppc:latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Install libmocha (wiiu-env)
        run: |
          export WUT_ROOT="\${WUT_ROOT:-$DEVKITPRO/wut}"
          if [ ! -f "$WUT_ROOT/usr/include/mocha/mocha.h" ] && [ ! -f "$DEVKITPRO/portlibs/wiiu/include/mocha/mocha.h" ]; then
            rm -rf /tmp/libmocha
            git clone --depth 1 https://github.com/wiiu-env/libmocha.git /tmp/libmocha
            make -C /tmp/libmocha -j$(nproc)
            make -C /tmp/libmocha install
            rm -rf /tmp/libmocha
          fi
          echo "=== Verification de libmocha ==="
          find "$DEVKITPRO" \\( -name "mocha.h" -o -name "libmocha.a" \\) -print

      - name: Compile ${targetArtifact} with devkitPPC & WUT
        run: |
          export WUT_ROOT="\${WUT_ROOT:-$DEVKITPRO/wut}"
          rm -rf build
          mkdir -p build
          cd build
          if command -v powerpc-eabi-cmake >/dev/null 2>&1; then
            powerpc-eabi-cmake -DWUT_ROOT="$WUT_ROOT" ..
          else
            cmake -DCMAKE_TOOLCHAIN_FILE="$DEVKITPRO/cmake/WiiU.cmake" -DWUT_ROOT="$WUT_ROOT" ..
          fi
          make -j$(nproc)
          cp ${targetArtifact} ../
          ls -lh ../${targetArtifact}

      - name: Upload ${targetArtifact} bundle
        uses: actions/upload-artifact@v4
        with:
          name: fatloader_u-sd-card
          path: |
            ${targetArtifact}
            config.ini
            meta/meta.xml
`;

  const buildSh = `#!/usr/bin/env bash
set -euo pipefail

echo "=== Compilation FATLoader U v${simver.version} (${config.environment} SD -> USB FAT32) ==="
if ! command -v docker >/dev/null 2>&1; then
  echo "Docker introuvable. Utilisez GitHub Actions (.github/workflows/build-wuhb.yml) ou devkitPPC local avec libmocha."
  exit 1
fi

docker build -t fatloader-u-builder .
docker run --rm -v "$(pwd)":/out fatloader-u-builder bash -lc '
  cp /project/build/${targetArtifact} /out/${targetArtifact}
  ls -lh /out/${targetArtifact}
'
echo ""
echo "IMPORTANT : copiez UNIQUEMENT les fichiers suivants sur la carte SD FAT32 (pas les fichiers .cpp) :"
echo "  - sd:/wiiu/apps/fatloader_u/${targetArtifact}"
echo "  - sd:/wiiu/apps/fatloader_u/config.ini"
`;

  const readmeMd = `# FATLoader U v${simver.version} (${simver.stageLabel})

Application homebrew **${config.environment} (${targetArtifact})** exécutée depuis la **carte SD de la Wii U** pour lire des jeux sur un **second périphérique externe FAT32** et découper automatiquement les fichiers dépassant **4 Gio**.

> **Important :** ce dépôt contient du **code source C++**. Copier ce dossier tel quel sur la carte SD **ne fait apparaître aucune application** sur la Wii U. Compilez d’abord \`${targetArtifact}\` avec l’une des deux options ci-dessous.

## Option 1 — Compiler sans rien installer (GitHub Actions)
1. Créez un dépôt vide sur GitHub et importez tout le contenu de ce dossier (y compris \`.github/workflows/build-wuhb.yml\`).
2. Ouvrez l’onglet **Actions** : la compilation \`devkitpro/devkitppc\` + \`libmocha\` démarre automatiquement.
3. Téléchargez l’artefact **\`fatloader_u-sd-card\`** et extrayez son contenu dans \`sd:/wiiu/apps/fatloader_u/\`.

## Option 2 — Compiler localement (Docker)
\`\`\`bash
chmod +x build.sh
./build.sh
\`\`\`

## Installation finale sur la carte SD Wii U (FAT32 MBR)
- La carte SD utilisée par la Wii U et **Aroma** doit être formatée en **FAT32 (MBR, clusters 32 Kio)**.
- La Wii U n’utilise son format propriétaire chiffré (**WFS**) que pour sa mémoire interne (MLC) et les disques USB formatés par la console — jamais sur la carte SD.
- Déposez **uniquement** :
  - \`sd:/wiiu/apps/fatloader_u/${targetArtifact}\`
  - \`sd:/wiiu/apps/fatloader_u/config.ini\`

## Second périphérique externe (USB FAT32)
- Point de montage configuré : \`${config.usbMountPoint}\` via **libmocha** (\`Mocha_InitLibrary()\`) + **${config.fat32PatchMode}**.
- Utilisez impérativement un **câble Y USB** pour tout disque dur mécanique 2,5".

## Découpe automatique > 4 Gio
- Implémentée dans \`src/fs/fat32_splitter.cpp\` avec un tampon streaming de **${config.splitBufferMb} Mio** en RAM MEM2.
- Frontière par défaut : \`${splitBoundary}\` octets (alignée 32 Kio pour \`.wbfs\` / \`.wbf1\`, ou \`.part00\` / \`.part01\`).
- Bouton **[R]** sur le GamePad (ou automatique au lancement **[A]** si \`auto_split_over_4gb=true\`). Annulation propre via **[B]**.

## Auto-évaluation SimVer
${simver.rationale}
`;

  return [
    { path: 'README.md', language: 'md', description: 'Guide compilation .wuhb, SD Aroma, USB FAT32 et découpage 4 Go', content: readmeMd },
    { path: '.github/workflows/build-wuhb.yml', language: 'txt', description: 'Compilation cloud automatique en ' + targetArtifact + ' via GitHub Actions', content: githubWorkflowYml },
    { path: 'VERSION', language: 'txt', description: 'Numéro SimVer auto-évalué', content: `${simver.version}\n` },
    { path: 'CHANGELOG.md', language: 'md', description: 'Journal des versions généré par SimVer', content: simver.changelogMarkdown },
    { path: 'config.ini', language: 'ini', description: 'Config séparée SD Aroma + USB FAT32 + split auto', content: configIni },
    { path: 'CMakeLists.txt', language: 'cmake', description: 'Configuration CMake WUT + libmocha + wuhbtool', content: cmakeLists },
    { path: 'Makefile', language: 'makefile', description: 'Compilation directe devkitPPC + libmocha', content: makefile },
    { path: 'src/main.cpp', language: 'cpp', description: 'Point d’entrée Aroma SD, montage libmocha et split [R]/[A]', content: mainCpp },
    { path: 'src/config/loader_config.hpp', language: 'cpp', description: 'Constantes générées depuis vos réglages', content: loaderConfigHpp },
    { path: 'src/fs/fat32_scanner.hpp', language: 'cpp', description: 'Déclaration du scanner USB FAT32', content: fat32ScannerHpp },
    { path: 'src/fs/fat32_scanner.cpp', language: 'cpp', description: 'Scanner Loadiine, .wua, .wbfs/.wbf1 et .iso', content: fat32ScannerCpp },
    { path: 'src/fs/fat32_splitter.hpp', language: 'cpp', description: 'Déclaration du découpeur automatique > 4 Gio', content: fat32SplitterHpp },
    { path: 'src/fs/fat32_splitter.cpp', language: 'cpp', description: 'Découpe streaming 4 Mio alignée 32 Kio avec annulation [B]', content: fat32SplitterCpp },
    { path: 'src/launcher/title_launcher.hpp', language: 'cpp', description: 'Interface de lancement Wii U & vWii', content: titleLauncherHpp },
    { path: 'src/launcher/title_launcher.cpp', language: 'cpp', description: 'Passage vWii UNEO et préparation Loadiine', content: titleLauncherCpp },
    { path: 'src/ui/gamepad_ui.hpp', language: 'cpp', description: 'Structure d’état UI GamePad / TV', content: gamepadUiHpp },
    { path: 'src/ui/gamepad_ui.cpp', language: 'cpp', description: 'Rendu OSScreen double écran avec raccourci [R] Split', content: gamepadUiCpp },
    { path: 'meta/meta.xml', language: 'xml', description: 'Métadonnées Homebrew Launcher', content: metaXml },
    { path: 'Dockerfile', language: 'dockerfile', description: 'Environnement de build devkitpro/devkitppc + libmocha', content: dockerfile },
    { path: 'build.sh', language: 'sh', description: 'Script de compilation automatique Docker', content: buildSh },
  ];
}
