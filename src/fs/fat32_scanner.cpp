#include "fat32_scanner.hpp"
#include "config/loader_config.hpp"

#include <algorithm>
#include <filesystem>
#include <system_error>

namespace fs_std = std::filesystem;

namespace fatloader::fs {

Fat32Scanner::Fat32Scanner(std::string usbMountPoint)
    : mountPoint_(std::move(usbMountPoint)) {}

bool Fat32Scanner::isMountAccessible() const {
    std::error_code ec;
    return fs_std::exists(mountPoint_, ec) && fs_std::is_directory(mountPoint_, ec);
}

std::vector<GameEntry> Fat32Scanner::scanAll() {
    std::vector<GameEntry> games;
    if (!isMountAccessible()) {
        return games;
    }

    scanWiiULoadiine(games);
    scanWiiUWua(games);
    scanWiiWbfs(games);
    scanWiiIso(games);

    std::sort(games.begin(), games.end(), [](const GameEntry& a, const GameEntry& b) {
        return a.title < b.title;
    });
    return games;
}

void Fat32Scanner::scanWiiULoadiine(std::vector<GameEntry>& out) {
    const fs_std::path base = fs_std::path(mountPoint_) / std::string(config::kWiiUGamesDir.substr(1));
    std::error_code ec;
    if (!fs_std::exists(base, ec)) return;

    for (const auto& dir : fs_std::directory_iterator(base, ec)) {
        if (!dir.is_directory(ec)) continue;
        const fs_std::path codeDir = dir.path() / "code";
        const fs_std::path metaXml = dir.path() / "meta" / "meta.xml";
        if (!fs_std::exists(codeDir, ec) || !fs_std::exists(metaXml, ec)) continue;

        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::LoadiineFolder;
        entry.title = dir.path().filename().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = codeDir.string();

        for (const auto& f : fs_std::recursive_directory_iterator(dir.path(), ec)) {
            if (!f.is_regular_file(ec)) continue;
            const auto sz = f.file_size(ec);
            entry.totalBytes += sz;
            entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
            if (f.path().extension() == ".rpx") {
                entry.parts.push_back(f.path().filename().string());
            }
        }

        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, entry.parts.size());
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiUWua(std::vector<GameEntry>& out) {
    const fs_std::path base = fs_std::path(mountPoint_) / std::string(config::kWiiUWuaDir.substr(1));
    std::error_code ec;
    if (!fs_std::exists(base, ec)) return;

    for (const auto& f : fs_std::directory_iterator(base, ec)) {
        if (!f.is_regular_file(ec) || f.path().extension() != ".wua") continue;
        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::WuaArchive;
        entry.title = f.path().stem().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = f.path().string();
        entry.totalBytes = f.file_size(ec);
        entry.largestFileBytes = entry.totalBytes;
        entry.parts.push_back(f.path().filename().string());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, 1);
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiWbfs(std::vector<GameEntry>& out) {
    const fs_std::path base = fs_std::path(mountPoint_) / std::string(config::kWiiWbfsDir.substr(1));
    std::error_code ec;
    if (!fs_std::exists(base, ec)) return;

    for (const auto& dir : fs_std::directory_iterator(base, ec)) {
        if (!dir.is_directory(ec)) continue;
        GameEntry entry;
        entry.platform = Platform::Wii;
        entry.format = GameFormat::Wbfs;
        entry.title = dir.path().filename().string();
        entry.titleId = extractBracketId(entry.title);

        for (const auto& f : fs_std::directory_iterator(dir.path(), ec)) {
            if (!f.is_regular_file(ec)) continue;
            const auto ext = f.path().extension().string();
            if (ext == ".wbfs" || (ext.size() == 5 && ext.rfind(".wbf", 0) == 0)) {
                const auto sz = f.file_size(ec);
                entry.totalBytes += sz;
                entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
                entry.parts.push_back(f.path().filename().string());
                if (ext == ".wbfs") {
                    entry.rootPath = f.path().string();
                }
            }
        }

        if (!entry.parts.empty()) {
            std::sort(entry.parts.begin(), entry.parts.end());
            entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, entry.parts.size());
            out.push_back(std::move(entry));
        }
    }
}

void Fat32Scanner::scanWiiIso(std::vector<GameEntry>& out) {
    const fs_std::path base = fs_std::path(mountPoint_) / std::string(config::kWiiIsoDir.substr(1));
    std::error_code ec;
    if (!fs_std::exists(base, ec)) return;

    for (const auto& f : fs_std::recursive_directory_iterator(base, ec)) {
        if (!f.is_regular_file(ec) || f.path().extension() != ".iso") continue;
        GameEntry entry;
        entry.platform = Platform::Wii;
        entry.format = GameFormat::Iso;
        entry.title = f.path().parent_path().filename().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = f.path().string();
        entry.totalBytes = f.file_size(ec);
        entry.largestFileBytes = entry.totalBytes;
        entry.parts.push_back(f.path().filename().string());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, 1);
        out.push_back(std::move(entry));
    }
}

Fat32Status Fat32Scanner::evaluateFat32Safety(GameFormat format,
                                              std::uint64_t largestFileBytes,
                                              std::size_t partCount) {
    if (largestFileBytes <= config::kFat32MaxFileBytes) {
        return Fat32Status::Ready;
    }
    if (format == GameFormat::Wbfs && partCount > 1) {
        return Fat32Status::Ready;
    }
    if (format == GameFormat::LoadiineFolder) {
        return Fat32Status::Incompatible;
    }
    return Fat32Status::SplitRequired;
}

std::string Fat32Scanner::extractBracketId(const std::string& name) {
    const auto open = name.find('[');
    const auto close = name.find(']', open == std::string::npos ? 0 : open);
    if (open != std::string::npos && close != std::string::npos && close > open + 1) {
        return name.substr(open + 1, close - open - 1);
    }
    return "UNKN00";
}

} // namespace fatloader::fs
