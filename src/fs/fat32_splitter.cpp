#include "fat32_splitter.hpp"
#include "config/loader_config.hpp"

#include <algorithm>
#include <cstdio>
#include <filesystem>
#include <iomanip>
#include <sstream>
#include <system_error>
#include <vector>

namespace fs_std = std::filesystem;

namespace fatloader::fs {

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

    if (!fs_std::exists(sourcePath, ec) || !fs_std::is_regular_file(sourcePath, ec)) {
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

    fs_std::create_directories(outputDir, ec);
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

    const std::size_t safeBufSize = std::max<std::size_t>(32 * 1024, bufferBytes);
    std::vector<unsigned char> buffer(safeBufSize);
    std::uint64_t totalWritten = 0;

    for (std::size_t partIdx = 0; partIdx < totalParts; ++partIdx) {
        const std::string partPath = makeSplitPartPath(outputDir, stem, isWbfsFormat, origExt, partIdx);
        FILE* out = std::fopen(partPath.c_str(), "wb");
        if (!out) {
            std::fclose(in);
            result.message = "Echec de creation du segment : " + partPath;
            return result;
        }

        const std::uint64_t remainingFile = totalBytes - totalWritten;
        std::uint64_t remainingPart = std::min<std::uint64_t>(splitLimitBytes, remainingFile);

        while (remainingPart > 0) {
            const std::size_t toRead = static_cast<std::size_t>(std::min<std::uint64_t>(safeBufSize, remainingPart));
            const std::size_t got = std::fread(buffer.data(), 1, toRead, in);
            if (got == 0) {
                std::fclose(out);
                std::fclose(in);
                result.message = "Erreur de lecture USB pendant le decoupage.";
                return result;
            }
            if (std::fwrite(buffer.data(), 1, got, out) != got) {
                std::fclose(out);
                std::fclose(in);
                result.message = "Erreur d'ecriture FAT32 (verifiez le cable Y USB).";
                return result;
            }

            remainingPart -= got;
            totalWritten += got;

            if (onProgress) {
                SplitProgress p;
                p.bytesWritten = totalWritten;
                p.totalBytes = totalBytes;
                p.currentPart = partIdx + 1;
                p.totalParts = totalParts;
                p.activeFilename = fs_std::path(partPath).filename().string();
                if (!onProgress(p)) {
                    std::fclose(out);
                    std::fclose(in);
                    fs_std::remove(partPath, ec);
                    result.message = "Decoupage annule par l'utilisateur.";
                    return result;
                }
            }
        }

        std::fclose(out);
        result.createdParts.push_back(partPath);
    }

    std::fclose(in);
    result.ok = true;
    result.wasSplit = true;
    result.message = "Decoupage FAT32 termine (" + std::to_string(totalParts) + " segments).";
    return result;
}

} // namespace fatloader::fs
