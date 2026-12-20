#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace fatloader::fs {

enum class Platform {
    WiiU,
    Wii,
};

enum class GameFormat {
    LoadiineFolder, // code/*.rpx + content/ + meta/meta.xml
    WuaArchive,     // .wua (decoupe auto si > 4 Gio - 1 o)
    Wbfs,           // .wbfs (+ .wbf1, .wbf2 si > 4 Gio)
    Iso,            // .iso (decoupe auto / conversion WBFS si > 4 Gio)
};

enum class Fat32Status {
    Ready,
    SplitRequired,
    Incompatible,
};

struct GameEntry {
    std::string title;
    std::string titleId;
    Platform platform;
    GameFormat format;
    std::string rootPath;
    std::uint64_t totalBytes = 0;
    std::uint64_t largestFileBytes = 0;
    std::vector<std::string> parts;
    Fat32Status status = Fat32Status::Ready;
};

class Fat32Scanner {
public:
    explicit Fat32Scanner(std::string usbMountPoint);

    bool isMountAccessible() const;
    std::vector<GameEntry> scanAll();

private:
    std::string mountPoint_;

    void scanWiiULoadiine(std::vector<GameEntry>& out);
    void scanWiiUWua(std::vector<GameEntry>& out);
    void scanWiiWbfs(std::vector<GameEntry>& out);
    void scanWiiIso(std::vector<GameEntry>& out);

    static Fat32Status evaluateFat32Safety(GameFormat format,
                                           std::uint64_t largestFileBytes,
                                           std::size_t partCount);
    static std::string extractBracketId(const std::string& name);
};

} // namespace fatloader::fs
