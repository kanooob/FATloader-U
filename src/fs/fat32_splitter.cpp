#include "fat32_splitter.hpp"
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
