#pragma once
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
 * - Wii U : redirection FS (libmocha + fatfs (USB FAT32))
 * - Wii : bascule vWii vers le forwarder UNEO (USB Loader GX)
 */
LaunchResult launchGame(const fs::GameEntry& game);

/** Bascule proprement vers le mode vWii */
LaunchResult launchVwiiForwarder(const std::string& forwarderId4);

} // namespace fatloader::launcher
