#include "gamepad_ui.hpp"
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
            ++i; // Ignore prefixes de ponctuation/espaces insecables
            out.push_back(' ');
        } else if (c >= 0xC0) {
            // Saute les octets de continuation UTF-8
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
    // Efface front et back buffers pour eviter les artefacts au demarrage / sortie vWii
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
            drawBoth(4, "Aucun pilote USB FAT32 integre sous Aroma.");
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
