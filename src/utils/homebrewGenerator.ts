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
 * - Includes a hardened streaming > 4 GiB automatic file splitter (src/fs/fat32_splitter.cpp)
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
set(CMAKE_CXX_EXTENSIONS OFF)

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

target_compile_definitions(fatloader_u PRIVATE
  __WIIU__
  __WUT__
  _FILE_OFFSET_BITS=64
)

target_compile_options(fatloader_u PRIVATE
  -Wall
  -Wextra
  -Wshadow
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
BUILD       := build
SOURCES     := src src/fs src/launcher src/ui
INCLUDES    := src $(WUT_ROOT)/usr/include $(WUT_ROOT)/include $(PORTLIBS)/include
LIBDIRS     := $(WUT_ROOT)/usr $(WUT_ROOT) $(PORTLIBS)
DEFINES     := -D__WIIU__ -D__WUT__ -D_FILE_OFFSET_BITS=64
CFLAGS      := -O2 -Wall -Wextra -Wshadow -MMD -MP $(MACHDEP) $(DEFINES) $(foreach dir,$(INCLUDES),-I$(dir))
CXXFLAGS    := $(CFLAGS) -std=c++20
LIBPATHS    := $(foreach dir,$(LIBDIRS),-L$(dir)/lib)
LIBS        := -lmocha -lwut -lm

CFILES      := $(foreach dir,$(SOURCES),$(wildcard $(dir)/*.c))
CPPFILES    := $(foreach dir,$(SOURCES),$(wildcard $(dir)/*.cpp))
OFILES      := $(patsubst %.cpp,$(BUILD)/%.o,$(CPPFILES)) $(patsubst %.c,$(BUILD)/%.o,$(CFILES))
DFILES      := $(OFILES:.o=.d)

ICON_FLAG   := $(if $(wildcard assets/icon.png),--icon=assets/icon.png,)

.PHONY: all clean

all: ${targetArtifact}

${targetArtifact}: $(TARGET).rpx
${isAroma ? `\t@wuhbtool $< $@ --name="FATLoader U" --short-name="FATLoader U" --author="FATLoader U" $(ICON_FLAG)` : `\t@cp $< $@`}

$(TARGET).rpx: $(TARGET).elf
\t@elf2rpl $< $@

$(TARGET).elf: $(OFILES)
\t@$(CXX) $(LDFLAGS) $(LIBPATHS) $(OFILES) $(LIBS) -o $@

$(BUILD)/%.o: %.cpp
\t@mkdir -p $(dir $@)
\t@$(CXX) $(CXXFLAGS) -c $< -o $@

$(BUILD)/%.o: %.c
\t@mkdir -p $(dir $@)
\t@$(CC) $(CFLAGS) -c $< -o $@

clean:
\trm -rf $(BUILD) $(TARGET).elf $(TARGET).rpx ${targetArtifact}

-include $(DFILES)
`;

  const loaderConfigHpp = `#pragma once
#include <cstddef>
#include <cstdint>
#include <string_view>

namespace fatloader::config {

inline constexpr std::string_view kAppName         = "FATLoader U";
inline constexpr std::string_view kSimVer          = "${escapeCppString(simver.version)}";
inline constexpr std::string_view kSimVerStage     = "${escapeCppString(simver.stageLabel)}";
inline constexpr std::string_view kEnvironment     = "${escapeCppString(config.environment)}";

// Carte SD Wii U (FAT32 MBR requis par ${escapeCppString(config.environment)} : sd:/wiiu/apps/fatloader_u/${escapeCppString(targetArtifact)})
inline constexpr std::string_view kSdMountPoint    = "${escapeCppString(config.sdMountPoint)}";
// Second peripherique externe USB formate en FAT32 (devoptab fourni par un driver FAT32 / fatfs)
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
inline constexpr std::size_t kSplitBufferBytes     = ${bufferBytes}ULL; // ${config.splitBufferMb} Mio en MEM2 (fallback dynamique)

inline constexpr bool kGamepadMirror  = ${config.gamepadMirror ? 'true' : 'false'};
inline constexpr bool kAutoBootLast   = ${config.autoBootLast ? 'true' : 'false'};
inline constexpr bool kEnableDebugLog = ${config.enableDebugLog ? 'true' : 'false'};

} // namespace fatloader::config
`;

  const fat32SplitterHpp = `#pragma once
#include <cstddef>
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
    std::uint64_t largestPartBytes = 0;
    std::vector<std::string> createdParts;
    std::string message;
};

/**
 * Callback invoquee pendant la decoupe pour rafraichir l'ecran GamePad/TV.
 * Retourner false annule proprement le decoupage (ex. bouton [B] ou HOME).
 */
using SplitProgressCallback = std::function<bool(const SplitProgress&)>;

/**
 * Decoupe automatiquement tout fichier depassant la limite FAT32 (4 Gio - 1 o)
 * en segments alignes 32 Kio (.wbfs/.wbf1..wbf9 ou .part00/.part01) via un
 * tampon streaming aligne et borne en RAM MEM2 (fallback dynamique en cas de
 * fragmentation memoire sur Wii U).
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
#include <cstdlib>
#include <filesystem>
#include <iomanip>
#include <memory>
#include <sstream>
#include <system_error>
#include <utility>
#include <vector>

namespace fs_std = std::filesystem;

namespace fatloader::fs {

namespace {

constexpr std::uint64_t kSectorAlignBytes = 32ULL * 1024ULL;
constexpr std::uint64_t kProgressThrottleBytes = 16ULL * 1024ULL * 1024ULL; // 16 Mio
constexpr std::size_t kDmaBufferAlign = 0x40; // 64 octets (cache line / DMA USB)
constexpr std::size_t kMaxWbfsParts = 10;     // .wbfs + .wbf1 .. .wbf9

struct FileCloser {
    void operator()(FILE* fp) const noexcept {
        if (fp) {
            std::fclose(fp);
        }
    }
};
using UniqueFile = std::unique_ptr<FILE, FileCloser>;

struct AlignedFree {
    void operator()(void* ptr) const noexcept {
        std::free(ptr);
    }
};
using UniqueAlignedBuffer = std::unique_ptr<unsigned char, AlignedFree>;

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

std::uint64_t ceilDivU64(std::uint64_t value, std::uint64_t divisor) {
    return (value / divisor) + ((value % divisor) != 0 ? 1ULL : 0ULL);
}

std::pair<UniqueAlignedBuffer, std::size_t> allocateStreamingBuffer(std::size_t requestedBytes) {
    std::size_t candidate = std::max<std::size_t>(kSectorAlignBytes, requestedBytes);
    // Arrondi a un multiple de kDmaBufferAlign requis par std::aligned_alloc
    candidate = (candidate + kDmaBufferAlign - 1) & ~(kDmaBufferAlign - 1);

    while (candidate >= kSectorAlignBytes) {
        void* raw = std::aligned_alloc(kDmaBufferAlign, candidate);
        if (raw) {
            return {UniqueAlignedBuffer(static_cast<unsigned char*>(raw)), candidate};
        }
        if (candidate == kSectorAlignBytes) {
            break;
        }
        candidate = std::max<std::size_t>(kSectorAlignBytes, candidate / 2);
        candidate = (candidate + kDmaBufferAlign - 1) & ~(kDmaBufferAlign - 1);
    }
    return {UniqueAlignedBuffer(nullptr), 0};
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
    if (sourcePath.empty() || outputDir.empty()) {
        result.message = "Chemin source ou dossier cible vide.";
        return result;
    }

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
        result.largestPartBytes = totalBytes;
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

    const std::uint64_t totalPartsU64 = ceilDivU64(totalBytes, splitLimitBytes);
    if (isWbfsFormat && totalPartsU64 > kMaxWbfsParts) {
        result.message = "Limite WBFS depassee (> 10 segments .wbf1..wbf9) avec cette taille de coupe.";
        return result;
    }
    if (totalPartsU64 > 100ULL) {
        result.message = "Nombre de segments excessif (> 100) avec cette taille de coupe.";
        return result;
    }
    const std::size_t totalParts = static_cast<std::size_t>(totalPartsU64);

    fs_std::create_directories(outputDir, ec);
    if (ec) {
        result.message = "Impossible de creer le dossier cible : " + outputDir;
        return result;
    }

    ec.clear();
    const auto space = fs_std::space(outputDir, ec);
    const std::uint64_t requiredBytes = totalBytes + (totalPartsU64 * kSectorAlignBytes);
    if (!ec && space.available < requiredBytes) {
        result.message = "Espace libre insuffisant sur le peripherique FAT32 cible.";
        return result;
    }

    const fs_std::path src(sourcePath);
    const std::string stem = src.stem().string();
    const std::string origExt = src.extension().string();

    UniqueFile in(std::fopen(sourcePath.c_str(), "rb"));
    if (!in) {
        result.message = "Echec d'ouverture en lecture : " + sourcePath;
        return result;
    }
    // Desactive le double buffering newlib puisque nous utilisons un tampon streaming aligne
    std::setvbuf(in.get(), nullptr, _IONBF, 0);

    auto [buffer, safeBufSize] = allocateStreamingBuffer(bufferBytes);
    if (!buffer || safeBufSize == 0) {
        result.message = "Allocation memoire MEM2 impossible pour le tampon de decoupage.";
        return result;
    }

    std::vector<std::string> writtenFiles;
    std::vector<std::string> finalPartPaths;
    writtenFiles.reserve(totalParts);
    finalPartPaths.reserve(totalParts);

    const std::string normSource = normalizePathForCompare(sourcePath);
    std::string deferredPart0Temp;
    std::string deferredPart0Final;
    std::uint64_t deferredPart0ExpectedBytes = 0;

    std::uint64_t totalWritten = 0;
    std::uint64_t largestPartWritten = 0;
    std::uint64_t lastReportedBytes = 0;
    int lastReportedPct = -1;

    for (std::size_t partIdx = 0; partIdx < totalParts; ++partIdx) {
        const std::string finalPath = makeSplitPartPath(outputDir, stem, isWbfsFormat, origExt, partIdx);
        // Evite la troncature destructive si part0 == sourcePath (decoupage sur place)
        const bool sameAsSource = (normalizePathForCompare(finalPath) == normSource);
        const std::string writePath = sameAsSource ? (finalPath + ".parttmp") : finalPath;

        const std::uint64_t remainingFile = totalBytes - totalWritten;
        const std::uint64_t partTargetBytes = std::min<std::uint64_t>(splitLimitBytes, remainingFile);
        std::uint64_t remainingPart = partTargetBytes;

        if (sameAsSource) {
            deferredPart0Temp = writePath;
            deferredPart0Final = finalPath;
            deferredPart0ExpectedBytes = partTargetBytes;
        }

        UniqueFile out(std::fopen(writePath.c_str(), "wb"));
        if (!out) {
            cleanupFiles(writtenFiles);
            result.message = "Echec de creation du segment : " + writePath;
            return result;
        }
        std::setvbuf(out.get(), nullptr, _IONBF, 0);
        writtenFiles.push_back(writePath);

        while (remainingPart > 0) {
            const std::size_t toRead = static_cast<std::size_t>(std::min<std::uint64_t>(safeBufSize, remainingPart));
            const std::size_t got = std::fread(buffer.get(), 1, toRead, in.get());
            if (got == 0) {
                const bool readError = (std::ferror(in.get()) != 0);
                out.reset();
                in.reset();
                cleanupFiles(writtenFiles);
                result.message = readError
                    ? "Erreur de lecture USB pendant le decoupage."
                    : "Fin de fichier inattendue pendant le decoupage.";
                return result;
            }
            if (std::fwrite(buffer.get(), 1, got, out.get()) != got) {
                out.reset();
                in.reset();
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
                        out.reset();
                        in.reset();
                        cleanupFiles(writtenFiles);
                        result.message = "Decoupage annule proprement.";
                        return result;
                    }
                }
            }
        }

        if (std::fflush(out.get()) != 0) {
            out.reset();
            in.reset();
            cleanupFiles(writtenFiles);
            result.message = "Erreur de vidage tampon FAT32 sur : " + writePath;
            return result;
        }
        FILE* rawOut = out.release();
        if (std::fclose(rawOut) != 0) {
            in.reset();
            cleanupFiles(writtenFiles);
            result.message = "Erreur de finalisation FAT32 sur : " + writePath;
            return result;
        }

        largestPartWritten = std::max(largestPartWritten, partTargetBytes);
        finalPartPaths.push_back(finalPath);
    }

    in.reset();

    // Remplace la source uniquement apres succes complet et verification de la taille de part0
    if (!deferredPart0Temp.empty()) {
        std::error_code szEc;
        const std::uint64_t tmpSize = fs_std::file_size(deferredPart0Temp, szEc);
        if (szEc || tmpSize != deferredPart0ExpectedBytes) {
            cleanupFiles(writtenFiles);
            result.message = "Verification de taille echouee pour : " + deferredPart0Temp + " (source conservee).";
            return result;
        }

        std::error_code rmEc;
        fs_std::remove(deferredPart0Final, rmEc);
        if (rmEc) {
            cleanupFiles(writtenFiles);
            result.message = "Impossible de remplacer la source ; fichiers temporaires supprimes.";
            return result;
        }

        std::error_code renEc;
        fs_std::rename(deferredPart0Temp, deferredPart0Final, renEc);
        if (renEc) {
            result.message = "Source supprimee mais echec de renommage : conservez " + deferredPart0Temp;
            return result;
        }
    }

    result.ok = true;
    result.wasSplit = true;
    result.largestPartBytes = largestPartWritten;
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
    WuaArchive,     // .wua (+ .part01, .part02 si decoupe)
    Wbfs,           // .wbfs (+ .wbf1..wbf9 si decoupe)
    Iso,            // .iso (+ .part01, .part02 si decoupe)
};

enum class Fat32Status {
    Ready,
    SplitRequired,
    Incompatible,
};

struct GameEntry {
    std::string title;
    std::string titleId;
    Platform platform = Platform::Wii;
    GameFormat format = GameFormat::Wbfs;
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
    std::vector<GameEntry> scanAll() const;

private:
    std::string mountPoint_;

    void scanWiiULoadiine(std::vector<GameEntry>& out) const;
    void scanWiiUWua(std::vector<GameEntry>& out) const;
    void scanWiiWbfs(std::vector<GameEntry>& out) const;
    void scanWiiIso(std::vector<GameEntry>& out) const;

    static Fat32Status evaluateFat32Safety(GameFormat format,
                                           std::uint64_t largestFileBytes);
    static std::string extractBracketId(const std::string& name);
};

} // namespace fatloader::fs
`;

  const fat32ScannerCpp = `#include "fat32_scanner.hpp"
#include "config/loader_config.hpp"

#include <algorithm>
#include <cctype>
#include <filesystem>
#include <map>
#include <system_error>

namespace fs_std = std::filesystem;

namespace fatloader::fs {

namespace {

constexpr int kMaxScanDepth = 8;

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

bool isGenericPartExtension(const std::string& lowerExt) {
    if (lowerExt.size() < 7 || lowerExt.rfind(".part", 0) != 0) {
        return false;
    }
    for (std::size_t i = 5; i < lowerExt.size(); ++i) {
        if (std::isdigit(static_cast<unsigned char>(lowerExt[i])) == 0) {
            return false;
        }
    }
    return true;
}

bool isLikelyTitleId(const std::string& token) {
    if (token.size() == 6) {
        return std::all_of(token.begin(), token.end(), [](unsigned char c) {
            return std::isalnum(c) != 0;
        });
    }
    if (token.size() == 16) {
        return std::all_of(token.begin(), token.end(), [](unsigned char c) {
            return std::isxdigit(c) != 0;
        });
    }
    return false;
}

bool isLessIgnoreCase(const std::string& a, const std::string& b) {
    const std::size_t len = std::min(a.size(), b.size());
    for (std::size_t i = 0; i < len; ++i) {
        const unsigned char ca = static_cast<unsigned char>(std::tolower(static_cast<unsigned char>(a[i])));
        const unsigned char cb = static_cast<unsigned char>(std::tolower(static_cast<unsigned char>(b[i])));
        if (ca != cb) {
            return ca < cb;
        }
    }
    return a.size() < b.size();
}

std::string extractBracketIdHelper(const std::string& name) {
    std::string firstNonEmpty;
    std::size_t pos = 0;
    while (pos < name.size()) {
        const auto open = name.find('[', pos);
        if (open == std::string::npos) {
            break;
        }
        const auto close = name.find(']', open + 1);
        if (close == std::string::npos) {
            break;
        }
        if (close > open + 1) {
            std::string candidate = name.substr(open + 1, close - open - 1);
            if (isLikelyTitleId(candidate)) {
                return candidate;
            }
            if (firstNonEmpty.empty()) {
                firstNonEmpty = std::move(candidate);
            }
        }
        pos = close + 1;
    }
    return firstNonEmpty.empty() ? "UNKN00" : firstNonEmpty;
}

fs_std::path joinMount(const std::string& mountPoint, std::string_view subDir) {
    std::string_view rel = subDir;
    while (!rel.empty() && rel.front() == '/') {
        rel.remove_prefix(1);
    }
    while (!rel.empty() && rel.back() == '/') {
        rel.remove_suffix(1);
    }
    return fs_std::path(mountPoint) / std::string(rel);
}

void collectGenericPartSiblings(const fs_std::path& dir,
                                const std::string& stemLower,
                                std::uint64_t& totalBytes,
                                std::uint64_t& largestFileBytes,
                                std::vector<std::string>& parts) {
    std::error_code ec;
    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator it(dir, opts, ec);
    const fs_std::directory_iterator end;
    if (ec) {
        return;
    }

    for (; it != end; it.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        std::error_code fEc;
        if (!it->is_regular_file(fEc) || fEc) {
            continue;
        }
        const fs_std::path p = it->path();
        if (toLowerAscii(p.stem().string()) != stemLower) {
            continue;
        }
        const std::string ext = toLowerAscii(p.extension().string());
        if (!isGenericPartExtension(ext)) {
            continue;
        }
        fEc.clear();
        const std::uint64_t sz = it->file_size(fEc);
        if (fEc) {
            continue;
        }
        totalBytes += sz;
        largestFileBytes = std::max(largestFileBytes, sz);
        parts.push_back(p.filename().string());
    }
}

void scanWbfsFolder(const fs_std::path& dir, std::vector<GameEntry>& out) {
    std::error_code ec;
    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator it(dir, opts, ec);
    const fs_std::directory_iterator end;
    if (ec) {
        return;
    }

    const std::string folderTitle = dir.filename().string();
    std::map<std::string, GameEntry> groupedByStem;

    for (; it != end; it.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        std::error_code fEc;
        if (!it->is_regular_file(fEc) || fEc) {
            continue;
        }
        const fs_std::path p = it->path();
        const std::string ext = toLowerAscii(p.extension().string());
        if (ext != ".wbfs" && !isWbfsSplitExtension(ext)) {
            continue;
        }
        fEc.clear();
        const std::uint64_t sz = it->file_size(fEc);
        if (fEc) {
            continue;
        }

        const std::string stem = p.stem().string();
        const std::string stemKey = toLowerAscii(stem);
        auto& entry = groupedByStem[stemKey];
        if (entry.title.empty()) {
            entry.platform = Platform::Wii;
            entry.format = GameFormat::Wbfs;
            entry.title = folderTitle;
        }
        entry.totalBytes += sz;
        entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
        entry.parts.push_back(p.filename().string());
        if (ext == ".wbfs") {
            entry.rootPath = p.string();
        }
    }

    for (auto& [stemKey, entry] : groupedByStem) {
        (void)stemKey;
        if (entry.parts.empty() || entry.rootPath.empty()) {
            continue;
        }
        std::sort(entry.parts.begin(), entry.parts.end());
        entry.titleId = extractBracketIdHelper(entry.title);
        if (entry.titleId == "UNKN00") {
            const std::string rootStem = fs_std::path(entry.rootPath).stem().string();
            entry.titleId = extractBracketIdHelper(rootStem);
        }
        entry.status = (entry.largestFileBytes <= config::kFat32MaxFileBytes)
            ? Fat32Status::Ready
            : Fat32Status::SplitRequired;
        out.push_back(std::move(entry));
    }
}

} // namespace

Fat32Scanner::Fat32Scanner(std::string usbMountPoint)
    : mountPoint_(std::move(usbMountPoint)) {}

bool Fat32Scanner::isMountAccessible() const {
    if (mountPoint_.empty()) {
        return false;
    }
    std::error_code ec;
    const bool exists = fs_std::exists(mountPoint_, ec);
    if (ec || !exists) {
        return false;
    }
    ec.clear();
    return fs_std::is_directory(mountPoint_, ec) && !ec;
}

std::vector<GameEntry> Fat32Scanner::scanAll() const {
    std::vector<GameEntry> games;
    if (!isMountAccessible()) {
        return games;
    }

    scanWiiULoadiine(games);
    scanWiiUWua(games);
    scanWiiWbfs(games);
    scanWiiIso(games);

    std::sort(games.begin(), games.end(), [](const GameEntry& a, const GameEntry& b) {
        return isLessIgnoreCase(a.title, b.title);
    });
    return games;
}

void Fat32Scanner::scanWiiULoadiine(std::vector<GameEntry>& out) const {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiUGamesDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) {
        return;
    }

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    const fs_std::directory_iterator end;
    if (ec) {
        return;
    }

    for (; baseIt != end; baseIt.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        std::error_code dirEc;
        if (!baseIt->is_directory(dirEc) || dirEc) {
            continue;
        }

        const fs_std::path gameDir = baseIt->path();
        const fs_std::path codeDir = gameDir / "code";
        const fs_std::path metaXml = gameDir / "meta" / "meta.xml";
        std::error_code checkEc;
        if (!fs_std::is_directory(codeDir, checkEc) || checkEc) {
            continue;
        }
        checkEc.clear();
        if (!fs_std::is_regular_file(metaXml, checkEc) || checkEc) {
            continue;
        }

        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::LoadiineFolder;
        entry.title = gameDir.filename().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = codeDir.string();

        std::error_code recEc;
        fs_std::recursive_directory_iterator recIt(gameDir, opts, recEc);
        const fs_std::recursive_directory_iterator recEnd;
        if (!recEc) {
            for (; recIt != recEnd; recIt.increment(recEc)) {
                if (recEc) {
                    recEc.clear();
                    break;
                }
                if (recIt.depth() > kMaxScanDepth) {
                    recIt.disable_recursion_pending();
                    continue;
                }
                std::error_code fEc;
                if (!recIt->is_regular_file(fEc) || fEc) {
                    continue;
                }
                fEc.clear();
                const std::uint64_t sz = recIt->file_size(fEc);
                if (fEc) {
                    continue;
                }
                entry.totalBytes += sz;
                entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
                if (toLowerAscii(recIt->path().extension().string()) == ".rpx") {
                    entry.parts.push_back(recIt->path().filename().string());
                }
            }
        }

        if (entry.parts.empty()) {
            continue; // Exclut les dossiers Loadiine incomplets sans executable .rpx
        }
        std::sort(entry.parts.begin(), entry.parts.end());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes);
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiUWua(std::vector<GameEntry>& out) const {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiUWuaDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) {
        return;
    }

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    const fs_std::directory_iterator end;
    if (ec) {
        return;
    }

    for (; baseIt != end; baseIt.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        std::error_code fEc;
        if (!baseIt->is_regular_file(fEc) || fEc) {
            continue;
        }
        const fs_std::path p = baseIt->path();
        if (toLowerAscii(p.extension().string()) != ".wua") {
            continue;
        }
        fEc.clear();
        const std::uint64_t sz = baseIt->file_size(fEc);
        if (fEc) {
            continue;
        }

        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::WuaArchive;
        entry.title = p.stem().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = p.string();
        entry.totalBytes = sz;
        entry.largestFileBytes = sz;
        entry.parts.push_back(p.filename().string());

        collectGenericPartSiblings(base, toLowerAscii(entry.title), entry.totalBytes, entry.largestFileBytes, entry.parts);
        std::sort(entry.parts.begin(), entry.parts.end());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes);
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiWbfs(std::vector<GameEntry>& out) const {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiWbfsDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) {
        return;
    }

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    const fs_std::directory_iterator end;
    if (ec) {
        return;
    }

    std::map<std::string, GameEntry> rootWbfs;

    for (; baseIt != end; baseIt.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        std::error_code entryEc;
        if (baseIt->is_directory(entryEc) && !entryEc) {
            scanWbfsFolder(baseIt->path(), out);
            continue;
        }

        // Supporte aussi les fichiers .wbfs/.wbf1 places directement dans /wbfs/
        entryEc.clear();
        if (!baseIt->is_regular_file(entryEc) || entryEc) {
            continue;
        }
        const fs_std::path p = baseIt->path();
        const std::string ext = toLowerAscii(p.extension().string());
        if (ext != ".wbfs" && !isWbfsSplitExtension(ext)) {
            continue;
        }
        entryEc.clear();
        const std::uint64_t sz = baseIt->file_size(entryEc);
        if (entryEc) {
            continue;
        }
        const std::string stem = p.stem().string();
        auto& entry = rootWbfs[toLowerAscii(stem)];
        if (entry.title.empty()) {
            entry.platform = Platform::Wii;
            entry.format = GameFormat::Wbfs;
            entry.title = stem;
            entry.titleId = extractBracketId(stem);
        }
        entry.totalBytes += sz;
        entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
        entry.parts.push_back(p.filename().string());
        if (ext == ".wbfs") {
            entry.rootPath = p.string();
        }
    }

    for (auto& [key, entry] : rootWbfs) {
        (void)key;
        if (entry.parts.empty() || entry.rootPath.empty()) {
            continue;
        }
        std::sort(entry.parts.begin(), entry.parts.end());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes);
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiIso(std::vector<GameEntry>& out) const {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiIsoDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) {
        return;
    }

    const fs_std::path baseNorm = base.lexically_normal();
    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::recursive_directory_iterator baseIt(base, opts, ec);
    const fs_std::recursive_directory_iterator end;
    if (ec) {
        return;
    }

    for (; baseIt != end; baseIt.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        if (baseIt.depth() > kMaxScanDepth) {
            baseIt.disable_recursion_pending();
            continue;
        }
        std::error_code fEc;
        if (!baseIt->is_regular_file(fEc) || fEc) {
            continue;
        }
        const fs_std::path p = baseIt->path();
        if (toLowerAscii(p.extension().string()) != ".iso") {
            continue;
        }
        fEc.clear();
        const std::uint64_t sz = baseIt->file_size(fEc);
        if (fEc) {
            continue;
        }

        const fs_std::path parent = p.parent_path();
        const bool isDirectlyInBase = (parent.lexically_normal() == baseNorm);

        GameEntry entry;
        entry.platform = Platform::Wii;
        entry.format = GameFormat::Iso;
        entry.title = isDirectlyInBase ? p.stem().string() : parent.filename().string();
        entry.titleId = extractBracketId(entry.title);
        if (entry.titleId == "UNKN00") {
            entry.titleId = extractBracketId(p.stem().string());
        }
        entry.rootPath = p.string();
        entry.totalBytes = sz;
        entry.largestFileBytes = sz;
        entry.parts.push_back(p.filename().string());

        collectGenericPartSiblings(parent, toLowerAscii(p.stem().string()), entry.totalBytes, entry.largestFileBytes, entry.parts);
        std::sort(entry.parts.begin(), entry.parts.end());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes);
        out.push_back(std::move(entry));
    }
}

Fat32Status Fat32Scanner::evaluateFat32Safety(GameFormat format,
                                              std::uint64_t largestFileBytes) {
    if (largestFileBytes <= config::kFat32MaxFileBytes) {
        return Fat32Status::Ready;
    }
    if (format == GameFormat::LoadiineFolder) {
        return Fat32Status::Incompatible;
    }
    // Tout fichier individuel > 4 Gio - 1 o viole la limite physique FAT32
    return Fat32Status::SplitRequired;
}

std::string Fat32Scanner::extractBracketId(const std::string& name) {
    return extractBracketIdHelper(name);
}

} // namespace fatloader::fs
`;

  const titleLauncherHpp = `#pragma once
#include "fs/fat32_scanner.hpp"
#include <string>

namespace fatloader::launcher {

struct LaunchResult {
    bool ok = false;
    bool exitRequested = false; // true si Cafe OS initie une transition (ex. vers vWii)
    std::string message;
};

/**
 * Orchestre le lancement depuis le peripherique USB FAT32 externe :
 * - Wii : bascule vWii vers le forwarder ${fwdId} (${escapeCppString(config.vwiiLoaderName)})
 * - Wii U : validation du chemin USB FAT32 (le lancement direct .rpx/.wua
 *   depuis un disque USB FAT32 requiert une integration Mocha/redirection FS)
 */
LaunchResult launchGame(const fs::GameEntry& game);

/** Bascule proprement vers un canal forwarder vWii (ID 4 caracteres ASCII). */
LaunchResult launchVwiiForwarder(const std::string& forwarderId4);

} // namespace fatloader::launcher
`;

  const titleLauncherCpp = `#include "title_launcher.hpp"
#include "config/loader_config.hpp"

#include <sysapp/launch.h>
#include <sysapp/title.h>
#include <algorithm>
#include <cctype>
#include <cstdint>

namespace fatloader::launcher {

namespace {

std::string normalizeForwarderId(std::string id4) {
    std::transform(id4.begin(), id4.end(), id4.begin(), [](unsigned char c) {
        return static_cast<char>(std::toupper(c));
    });
    return id4;
}

bool isValidForwarderId(const std::string& id4) {
    if (id4.size() != 4) {
        return false;
    }
    for (unsigned char ch : id4) {
        if (!std::isalnum(ch)) {
            return false;
        }
    }
    return true;
}

std::uint64_t makeVwiiChannelTitleId(const std::string& id4) {
    std::uint32_t low = 0;
    for (std::size_t i = 0; i < 4; ++i) {
        low = (low << 8) | static_cast<unsigned char>(id4[i]);
    }
    return (0x00010001ULL << 32) | static_cast<std::uint64_t>(low);
}

} // namespace

LaunchResult launchVwiiForwarder(const std::string& forwarderId4) {
    const std::string normalizedId = normalizeForwarderId(forwarderId4);
    if (!isValidForwarderId(normalizedId)) {
        return {false, false, "Identifiant forwarder vWii invalide (4 car. alphanum., ex. UNEO)."};
    }

    const std::uint64_t vwiiTid = makeVwiiChannelTitleId(normalizedId);
    // Remarque materielle : a verifier sur console ${escapeCppString(config.environment)} (SYSCheckTitleExists cible
    // principalement les titres Wii U ; certaines versions peuvent necessiter un lancement direct).
    if (!SYSCheckTitleExists(vwiiTid)) {
        return {false, false, "Forwarder vWii introuvable (" + normalizedId + "). Installez la chaine WAD."};
    }

    // API publique WUT (evite _SYSLaunchTitleWithStdArgsInNoSplash avec args nullptr)
    SYSLaunchTitle(vwiiTid);
    return {true, true, "Transition vers vWii initiee (" + normalizedId + ")."};
}

LaunchResult launchGame(const fs::GameEntry& game) {
    if (game.status == fs::Fat32Status::Incompatible) {
        return {false, false, "Fichier > 4 Gio incompatible FAT32. Reconvertissez ce titre."};
    }
    if (game.status == fs::Fat32Status::SplitRequired) {
        return {false, false, "Fichier > 4 Gio : appuyez sur [R] pour decouper automatiquement."};
    }

    if (game.platform == fs::Platform::Wii) {
        return launchVwiiForwarder(std::string(config::kVwiiForwarderId));
    }

    // Limitation connue : la redirection FS Wii U depuis USB FAT32 (hors WFS) n'est pas
    // encore cablee vers un loader .rpx/.wua ; on valide et prepare le chemin uniquement.
    return {
        true,
        false,
        "Chemin Wii U pret (non lance automatiquement) : " + game.rootPath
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
    bool usbFat32Mounted = false;
    bool sdFallbackChecked = false;
    std::string activeSourceLabel;
};

/** Retourne les indices dans state.games correspondant au filtre actif. */
std::vector<std::size_t> getFilteredIndices(const UiState& state);

void setScreenBuffers(void* tvBuf, std::size_t tvSize, void* drcBuf, std::size_t drcSize);
void clearAllBuffers();
void renderFrame(const UiState& state, const std::vector<std::size_t>& filtered);
void renderFrame(const UiState& state);

} // namespace fatloader::ui
`;

  const gamepadUiCpp = `#include "gamepad_ui.hpp"
#include "config/loader_config.hpp"

#include <coreinit/cache.h>
#include <coreinit/screen.h>
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <string>

namespace fatloader::ui {

namespace {

constexpr std::size_t kMaxVisibleRows = 12;
constexpr std::size_t kMaxStatusChars = 64; // Sur sur GamePad DRC (854px)
constexpr std::uint32_t kBgColor = 0x0F172AFF; // Format WUT 0xRRGGBBAA (opaque)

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

// OSScreenPutFontEx n'interprete que l'ASCII 8 bits : convertit les accents UTF-8 courants
std::string sanitizeToAscii(const std::string& input) {
    std::string out;
    out.reserve(input.size());
    for (std::size_t i = 0; i < input.size(); ++i) {
        const unsigned char c = static_cast<unsigned char>(input[i]);
        if (c < 0x80) {
            out.push_back(static_cast<char>(c));
        } else if (c == 0xC3 && i + 1 < input.size()) {
            const unsigned char next = static_cast<unsigned char>(input[++i]);
            switch (next) {
                case 0xA0: case 0xA1: case 0xA2: case 0xA4: out.push_back('a'); break;
                case 0xA7: out.push_back('c'); break;
                case 0xA8: case 0xA9: case 0xAA: case 0xAB: out.push_back('e'); break;
                case 0xAC: case 0xAD: case 0xAE: case 0xAF: out.push_back('i'); break;
                case 0xB2: case 0xB3: case 0xB4: case 0xB6: out.push_back('o'); break;
                case 0xB9: case 0xBA: case 0xBB: case 0xBC: out.push_back('u'); break;
                case 0x80: case 0x81: case 0x82: case 0x84: out.push_back('A'); break;
                case 0x87: out.push_back('C'); break;
                case 0x88: case 0x89: case 0x8A: case 0x8B: out.push_back('E'); break;
                case 0x8C: case 0x8D: case 0x8E: case 0x8F: out.push_back('I'); break;
                case 0x92: case 0x93: case 0x94: case 0x96: out.push_back('O'); break;
                case 0x99: case 0x9A: case 0x9B: case 0x9C: out.push_back('U'); break;
                default: out.push_back('?'); break;
            }
        } else if (c == 0xC2 && i + 1 < input.size()) {
            ++i;
            out.push_back(' ');
        } else if (c >= 0xC0) {
            while (i + 1 < input.size() && (static_cast<unsigned char>(input[i + 1]) & 0xC0) == 0x80) {
                ++i;
            }
            out.push_back('?');
        }
    }
    return out;
}

std::string truncateLine(const std::string& text, std::size_t maxChars) {
    if (text.size() <= maxChars) {
        return text;
    }
    if (maxChars <= 3) {
        return text.substr(0, maxChars);
    }
    return text.substr(0, maxChars - 3) + "...";
}

void drawConsoleLine(OSScreenID screen, std::uint32_t row, const char* text) {
    OSScreenPutFontEx(screen, 0, row, text);
}

void drawBoth(std::uint32_t row, const char* text) {
    if (gTvBuf) {
        drawConsoleLine(SCREEN_TV, row, text);
    }
    if constexpr (config::kGamepadMirror) {
        if (gDrcBuf) {
            drawConsoleLine(SCREEN_DRC, row, text);
        }
    }
}

void flushAndFlip(OSScreenID screen, void* buf, std::size_t size) {
    if (!buf || size == 0) {
        return;
    }
    DCFlushRange(buf, static_cast<std::uint32_t>(size));
    OSScreenFlipBuffersEx(screen);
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

void clearAllBuffers() {
    for (int i = 0; i < 2; ++i) {
        if (gTvBuf) {
            OSScreenClearBufferEx(SCREEN_TV, kBgColor);
            flushAndFlip(SCREEN_TV, gTvBuf, gTvSize);
        }
        if constexpr (config::kGamepadMirror) {
            if (gDrcBuf) {
                OSScreenClearBufferEx(SCREEN_DRC, kBgColor);
                flushAndFlip(SCREEN_DRC, gDrcBuf, gDrcSize);
            }
        }
    }
}

void renderFrame(const UiState& state, const std::vector<std::size_t>& filtered) {
    if (!gTvBuf && !gDrcBuf) {
        return;
    }

    if (gTvBuf) {
        OSScreenClearBufferEx(SCREEN_TV, kBgColor);
    }
    if constexpr (config::kGamepadMirror) {
        if (gDrcBuf) {
            OSScreenClearBufferEx(SCREEN_DRC, kBgColor);
        }
    }

    const std::size_t safeSelected = filtered.empty()
        ? 0
        : std::min(state.selectedIndex, filtered.size() - 1);

    const std::string sourceLabel = state.activeSourceLabel.empty() ? "AUCUN-USB" : state.activeSourceLabel;
    std::string header = "FATLoader U v" + std::string(config::kSimVer) +
                         " | " + std::string(config::kEnvironment) +
                         " | " + sourceLabel + " | " + formatFilter(state.filter);
    if (!filtered.empty()) {
        header += " (" + std::to_string(safeSelected + 1) + "/" + std::to_string(filtered.size()) + ")";
    }
    drawBoth(0, header.c_str());

    const char* controls = "[A] Lancer [L] vWii [R] Split [X] Filtre [Y] Rescan [-] Quitter";
    drawBoth(1, controls);

    if (filtered.empty()) {
        if (state.usbFat32Mounted) {
            drawBoth(4, "USB FAT32 detecte, mais 0 jeu pour ce filtre.");
            drawBoth(5, "Dossiers scannes: /wbfs, /games, /wiiu/games, /wiiu/roms.");
            drawBoth(6, "Appuyez sur [X] pour changer le filtre ou [Y] rescanner.");
            drawBoth(8, "[L] Lancer vWii (UNEO / USB Loader GX) directement.");
            drawBoth(9, "[-] / SELECT ou [HOME] pour quitter proprement.");
        } else {
            drawBoth(4, "Aucun pilote USB FAT32 integre sous ${escapeCppString(config.environment)}.");
            drawBoth(5, "Changer de port USB ne resoudra pas ce manque.");
            drawBoth(6, "vWii lit ce disque grace au cIOS (USB Loader GX).");
            if (state.sdFallbackChecked) {
                drawBoth(7, "Carte SD scannee (/wbfs, /games, /wiiu/*): 0 jeu.");
            } else {
                drawBoth(7, "Carte SD non lisible (sd:/ ou fs:/vol/external01).");
            }
            drawBoth(8, "[L] Lancer vWii (UNEO / USB Loader GX) directement.");
            drawBoth(9, "[-] / SELECT ou [HOME] pour quitter proprement.");
        }
    } else {
        std::size_t startIdx = 0;
        if (safeSelected >= kMaxVisibleRows) {
            startIdx = safeSelected - kMaxVisibleRows + 1;
        }
        const std::size_t endIdx = std::min(filtered.size(), startIdx + kMaxVisibleRows);

        std::uint32_t row = 3;
        for (std::size_t pos = startIdx; pos < endIdx; ++pos) {
            const auto& game = state.games[filtered[pos]];
            const bool selected = (pos == safeSelected);
            const std::string cleanTitle = truncateLine(sanitizeToAscii(game.title), 24);
            const std::string cleanId = truncateLine(sanitizeToAscii(game.titleId), 16);
            char line[128];
            std::snprintf(
                line,
                sizeof(line),
                "%s %-5s %-24.24s [%-6.6s] %s",
                selected ? ">" : " ",
                game.platform == fs::Platform::WiiU ? "Wii U" : "Wii  ",
                cleanTitle.c_str(),
                cleanId.c_str(),
                formatStatus(game.status)
            );
            drawBoth(row, line);
            ++row;
        }
    }

    if (!state.statusMessage.empty()) {
        const std::string statusLine = truncateLine(sanitizeToAscii(state.statusMessage), kMaxStatusChars);
        drawBoth(16, statusLine.c_str());
    }

    flushAndFlip(SCREEN_TV, gTvBuf, gTvSize);
    if constexpr (config::kGamepadMirror) {
        flushAndFlip(SCREEN_DRC, gDrcBuf, gDrcSize);
    }
}

void renderFrame(const UiState& state) {
    const auto filtered = getFilteredIndices(state);
    renderFrame(state, filtered);
}

} // namespace fatloader::ui
`;

  const mainCpp = `#include "config/loader_config.hpp"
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
    // Sous ${escapeCppString(config.environment)}, ${escapeCppString(targetArtifact)} tourne depuis la carte SD (fs:/vol/external01).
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

    return {false, "", "Aucun pilote USB FAT32 integre (mode Wii U/${escapeCppString(config.environment)})."};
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
    state.statusMessage = "Chargement... Verification libmocha et ${escapeCppString(config.usbMountPoint)}...";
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
  test -f /project/build/${targetArtifact}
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
- Implémentée dans \`src/fs/fat32_splitter.cpp\` avec un tampon streaming aligné de **${config.splitBufferMb} Mio** en RAM MEM2 (fallback dynamique en cas de fragmentation).
- Frontière par défaut : \`${splitBoundary}\` octets (alignée 32 Kio pour \`.wbfs\` / \`.wbf1..wbf9\`, ou \`.part00\` / \`.part01\`).
- Bouton **[R]** sur le GamePad (ou automatique au lancement **[A]** si \`auto_split_over_4gb=true\`). Annulation propre via **[B]** ou **HOME**.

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
    { path: 'Makefile', language: 'makefile', description: 'Compilation out-of-tree devkitPPC + libmocha (-MMD -D_FILE_OFFSET_BITS=64)', content: makefile },
    { path: 'src/main.cpp', language: 'cpp', description: 'Point d’entrée Aroma SD, MochaSession RAII, VPADInit et cadence 60 Hz', content: mainCpp },
    { path: 'src/config/loader_config.hpp', language: 'cpp', description: 'Constantes générées depuis vos réglages', content: loaderConfigHpp },
    { path: 'src/fs/fat32_scanner.hpp', language: 'cpp', description: 'Déclaration du scanner USB FAT32', content: fat32ScannerHpp },
    { path: 'src/fs/fat32_scanner.cpp', language: 'cpp', description: 'Scanner Loadiine, .wua/.partXX, .wbfs/.wbf1..9 (racine & dossier) et .iso', content: fat32ScannerCpp },
    { path: 'src/fs/fat32_splitter.hpp', language: 'cpp', description: 'Déclaration du découpeur automatique > 4 Gio', content: fat32SplitterHpp },
    { path: 'src/fs/fat32_splitter.cpp', language: 'cpp', description: 'Découpe RAII streaming aligné MEM2 avec fallback & vérif taille', content: fat32SplitterCpp },
    { path: 'src/launcher/title_launcher.hpp', language: 'cpp', description: 'Interface de lancement Wii U & vWii', content: titleLauncherHpp },
    { path: 'src/launcher/title_launcher.cpp', language: 'cpp', description: 'Passage vWii SYSLaunchTitle et validation Loadiine', content: titleLauncherCpp },
    { path: 'src/ui/gamepad_ui.hpp', language: 'cpp', description: 'Structure d’état UI GamePad / TV', content: gamepadUiHpp },
    { path: 'src/ui/gamepad_ui.cpp', language: 'cpp', description: 'Rendu OSScreen ASCII double écran opaque & zéro allocation par frame', content: gamepadUiCpp },
    { path: 'meta/meta.xml', language: 'xml', description: 'Métadonnées Homebrew Launcher', content: metaXml },
    { path: 'Dockerfile', language: 'dockerfile', description: 'Environnement de build devkitpro/devkitppc + libmocha', content: dockerfile },
    { path: 'build.sh', language: 'sh', description: 'Script de compilation automatique Docker', content: buildSh },
  ];
}
