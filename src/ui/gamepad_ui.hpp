#pragma once
#include "fs/fat32_scanner.hpp"
#include <vector>

namespace fatloader::ui {

enum class PlatformFilter {
    All,
    WiiU,
    Wii,
};

struct UiState {
    std::vector<fs::GameEntry> games;
    PlatformFilter filter = PlatformFilter::All;
    std::size_t selectedIndex = 0;
    std::string statusMessage;
};

void renderFrame(const UiState& state);

} // namespace fatloader::ui
