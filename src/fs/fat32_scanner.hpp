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
    WuaArchive,     // .wua (+ .part01, .part02 si decoupe)
    Wbfs,           // .wbfs (+ .wbf1..wbf9 si decoupe)
    Iso,            // .iso (+ .part01, .part02 si decoupe)
};

enum class Fat32Status {
    Ready,
    SplitRequired,
    Incompatible,
};

struct GameEntry {
    std::string title;
    std::string titleId;
    Platform platform = Platform::Wii;
    GameFormat format = GameFormat::Wbfs;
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
    std::vector<GameEntry> scanAll() const;

private:
    std::string mountPoint_;

    void scanWiiULoadiine(std::vector<GameEntry>& out) const;
    void scanWiiUWua(std::vector<GameEntry>& out) const;
    void scanWiiWbfs(std::vector<GameEntry>& out) const;
    void scanWiiIso(std::vector<GameEntry>& out) const;

    static Fat32Status evaluateFat32Safety(GameFormat format,
                                           std::uint64_t largestFileBytes);
    static std::string extractBracketId(const std::string& name);
};

} // namespace fatloader::fs
