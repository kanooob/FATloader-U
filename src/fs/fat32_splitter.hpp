#pragma once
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
