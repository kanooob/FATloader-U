#pragma once
#include <cstddef>
#include <cstdint>
#include <string_view>

namespace fatloader::config {

inline constexpr std::string_view kAppName         = "FATLoader U";
inline constexpr std::string_view kSimVer          = "0.11.7";
inline constexpr std::string_view kSimVerStage     = "Bêta pré-console";
inline constexpr std::string_view kEnvironment     = "Aroma";

// Carte SD Wii U (FAT32 MBR requis par Aroma : sd:/wiiu/apps/fatloader_u/fatloader_u.wuhb)
inline constexpr std::string_view kSdMountPoint    = "fs:/vol/external01";
// Second peripherique externe USB formate en FAT32 (devoptab fourni par un driver FAT32 / fatfs)
inline constexpr std::string_view kUsbMountPoint   = "usb_fat32:/";

inline constexpr std::string_view kWiiUGamesDir    = "/wiiu/games";
inline constexpr std::string_view kWiiUWuaDir      = "/wiiu/roms";
inline constexpr std::string_view kWiiWbfsDir      = "/wbfs";
inline constexpr std::string_view kWiiIsoDir       = "/games";
inline constexpr std::string_view kPatchMode       = "libmocha + fatfs (USB FAT32)";
inline constexpr std::string_view kVwiiForwarderId = "UNEO";
inline constexpr std::string_view kVwiiLoaderName  = "USB Loader GX";
inline constexpr std::string_view kVideoMode       = "Auto";
inline constexpr std::string_view kLanguage        = "fr";

// Limite physique FAT32 (2^32 - 1 octets) et decoupage WBFS aligne 32 Kio
inline constexpr std::uint64_t kFat32MaxFileBytes  = 4294967295ULL;
inline constexpr std::uint64_t kWbfsSplitBytes     = 4294934528ULL;
inline constexpr std::uint32_t kClusterSizeKb      = 32;

// Decoupeur automatique streaming (> 4 Gio)
inline constexpr bool kAutoSplitOver4Gb            = true;
inline constexpr std::size_t kSplitBufferBytes     = 4194304ULL; // 4 Mio en MEM2 (fallback dynamique)

inline constexpr bool kGamepadMirror  = true;
inline constexpr bool kAutoBootLast   = false;
inline constexpr bool kEnableDebugLog = false;

} // namespace fatloader::config
