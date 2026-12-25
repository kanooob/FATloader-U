#pragma once
#include "fs/fat32_scanner.hpp"
#include <cstddef>
#include <string>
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
    bool usbFat32Mounted = false;
    bool sdFallbackChecked = false;
    std::string activeSourceLabel;
};

/** Retourne les indices dans state.games correspondant au filtre actif. */
std::vector<std::size_t> getFilteredIndices(const UiState& state);

void setScreenBuffers(void* tvBuf, std::size_t tvSize, void* drcBuf, std::size_t drcSize);
void clearAllBuffers();
void renderFrame(const UiState& state, const std::vector<std::size_t>& filtered);
void renderFrame(const UiState& state);

} // namespace fatloader::ui
