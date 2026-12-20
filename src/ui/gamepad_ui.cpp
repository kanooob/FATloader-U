#include "gamepad_ui.hpp"
#include "config/loader_config.hpp"

#include <coreinit/screen.h>
#include <cstdio>
#include <string>

namespace fatloader::ui {

namespace {

const char* formatStatus(fs::Fat32Status status) {
    switch (status) {
        case fs::Fat32Status::Ready:         return "[PRET]";
        case fs::Fat32Status::SplitRequired: return "[SPLIT >4G]";
        case fs::Fat32Status::Incompatible:  return "[INCOMP]";
    }
    return "[?]";
}

void drawConsoleLine(OSScreenID screen, int row, const char* text) {
    OSScreenPutFontEx(screen, 0, row, text);
}

} // namespace

void renderFrame(const UiState& state) {
    OSScreenClearBufferEx(SCREEN_TV, 0x0F172A00);
    OSScreenClearBufferEx(SCREEN_DRC, 0x0F172A00);

    const std::string header = "FATLoader U v" + std::string(config::kSimVer) +
                               " | SD:" + std::string(config::kEnvironment) +
                               " -> USB:" + std::string(config::kUsbMountPoint);
    drawConsoleLine(SCREEN_TV, 0, header.c_str());
    drawConsoleLine(SCREEN_DRC, 0, header.c_str());

    const char* controls = "[A] Lancer  [R] Split auto >4Go  [X] Filtre  [Y] Rescan USB  [HOME] Quitter";
    drawConsoleLine(SCREEN_TV, 1, controls);
    drawConsoleLine(SCREEN_DRC, 1, controls);

    int row = 3;
    std::size_t idx = 0;
    for (const auto& game : state.games) {
        if (state.filter == PlatformFilter::WiiU && game.platform != fs::Platform::WiiU) continue;
        if (state.filter == PlatformFilter::Wii && game.platform != fs::Platform::Wii) continue;

        const bool selected = (idx == state.selectedIndex);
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
        ++idx;
        if (row > 14) break;
    }

    if (state.games.empty()) {
        drawConsoleLine(SCREEN_TV, 4, "Aucun jeu detecte sur le peripherique USB FAT32.");
        drawConsoleLine(SCREEN_DRC, 4, "App lancee depuis la carte SD (FAT32 MBR). Verifiez le cable Y USB.");
    }

    if (!state.statusMessage.empty()) {
        drawConsoleLine(SCREEN_TV, 16, state.statusMessage.c_str());
        drawConsoleLine(SCREEN_DRC, 16, state.statusMessage.c_str());
    }

    OSScreenFlipBuffersEx(SCREEN_TV);
    OSScreenFlipBuffersEx(SCREEN_DRC);
}

} // namespace fatloader::ui
