#include "gamepad_ui.hpp"
#include "config/loader_config.hpp"

#include <coreinit/cache.h>
#include <coreinit/screen.h>
#include <algorithm>
#include <cstdio>
#include <string>

namespace fatloader::ui {

namespace {

constexpr std::size_t kMaxVisibleRows = 12;
constexpr std::size_t kMaxStatusChars = 74;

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

void drawConsoleLine(OSScreenID screen, int row, const char* text) {
    OSScreenPutFontEx(screen, 0, row, text);
}

std::string truncateLine(const std::string& text, std::size_t maxChars) {
    if (text.size() <= maxChars) return text;
    return text.substr(0, maxChars - 3) + "...";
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

void renderFrame(const UiState& state) {
    OSScreenClearBufferEx(SCREEN_TV, 0x0F172A00);
    if constexpr (config::kGamepadMirror) {
        OSScreenClearBufferEx(SCREEN_DRC, 0x0F172A00);
    }

    const std::vector<std::size_t> filtered = getFilteredIndices(state);
    const std::size_t safeSelected = filtered.empty()
        ? 0
        : std::min(state.selectedIndex, filtered.size() - 1);

    const std::string header = "FATLoader U v" + std::string(config::kSimVer) +
                               " | SD:" + std::string(config::kEnvironment) +
                               " -> USB:" + std::string(config::kUsbMountPoint) +
                               " | " + formatFilter(state.filter);
    drawConsoleLine(SCREEN_TV, 0, header.c_str());
    if constexpr (config::kGamepadMirror) {
        drawConsoleLine(SCREEN_DRC, 0, header.c_str());
    }

    const char* controls = "[A] Lancer  [R] Split auto >4Go  [X] Filtre  [Y] Rescan  [HOME] Quitter";
    drawConsoleLine(SCREEN_TV, 1, controls);
    if constexpr (config::kGamepadMirror) {
        drawConsoleLine(SCREEN_DRC, 1, controls);
    }

    if (filtered.empty()) {
        drawConsoleLine(SCREEN_TV, 4, "Aucun jeu affiche pour ce filtre sur l'USB FAT32.");
        if constexpr (config::kGamepadMirror) {
            drawConsoleLine(SCREEN_DRC, 4, "App SD (FAT32 MBR). Verifiez le filtre ou le cable Y USB.");
        }
    } else {
        // Fenetre glissante pour afficher la selection meme au-dela de 12 titres
        std::size_t startIdx = 0;
        if (safeSelected >= kMaxVisibleRows) {
            startIdx = safeSelected - kMaxVisibleRows + 1;
        }
        const std::size_t endIdx = std::min(filtered.size(), startIdx + kMaxVisibleRows);

        int row = 3;
        for (std::size_t pos = startIdx; pos < endIdx; ++pos) {
            const auto& game = state.games[filtered[pos]];
            const bool selected = (pos == safeSelected);
            char line[128];
            std::snprintf(
                line,
                sizeof(line),
                "%s %-5s %-27.27s [%s] %s",
                selected ? ">" : " ",
                game.platform == fs::Platform::WiiU ? "Wii U" : "Wii  ",
                game.title.c_str(),
                game.titleId.c_str(),
                formatStatus(game.status)
            );
            drawConsoleLine(SCREEN_TV, row, line);
            if constexpr (config::kGamepadMirror) {
                drawConsoleLine(SCREEN_DRC, row, line);
            }
            ++row;
        }
    }

    if (!state.statusMessage.empty()) {
        const std::string statusLine = truncateLine(state.statusMessage, kMaxStatusChars);
        drawConsoleLine(SCREEN_TV, 16, statusLine.c_str());
        if constexpr (config::kGamepadMirror) {
            drawConsoleLine(SCREEN_DRC, 16, statusLine.c_str());
        }
    }

    if (gTvBuf && gTvSize > 0) {
        DCFlushRange(gTvBuf, gTvSize);
    }
    OSScreenFlipBuffersEx(SCREEN_TV);

    if constexpr (config::kGamepadMirror) {
        if (gDrcBuf && gDrcSize > 0) {
            DCFlushRange(gDrcBuf, gDrcSize);
        }
        OSScreenFlipBuffersEx(SCREEN_DRC);
    }
}

} // namespace fatloader::ui
