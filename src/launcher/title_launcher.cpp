#include "title_launcher.hpp"
#include "config/loader_config.hpp"

#include <sysapp/launch.h>
#include <sysapp/title.h>
#include <cstring>

namespace fatloader::launcher {

namespace {

std::uint64_t makeVwiiChannelTitleId(const std::string& id4) {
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
    // Prerequis vWii : forwarder (USB Loader GX) + cIOS d2x v11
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
