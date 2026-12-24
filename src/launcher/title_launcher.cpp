#include "title_launcher.hpp"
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
    // Remarque materielle : a verifier sur console Aroma (SYSCheckTitleExists cible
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
