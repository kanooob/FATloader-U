#pragma once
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
 * - Wii : bascule vWii vers le forwarder configure (ex. UNEO / USB Loader GX)
 * - Wii U : validation du chemin USB FAT32 (le lancement direct .rpx/.wua
 *   depuis un disque USB FAT32 requiert une integration Mocha/redirection FS)
 */
LaunchResult launchGame(const fs::GameEntry& game);

/** Bascule proprement vers un canal forwarder vWii (ID 4 caracteres ASCII). */
LaunchResult launchVwiiForwarder(const std::string& forwarderId4);

} // namespace fatloader::launcher
