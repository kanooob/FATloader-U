#include "fat32_splitter.hpp"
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
