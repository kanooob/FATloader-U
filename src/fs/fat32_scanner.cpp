#include "fat32_scanner.hpp"
#include "config/loader_config.hpp"

#include <algorithm>
#include <cctype>
#include <filesystem>
#include <system_error>

namespace fs_std = std::filesystem;

namespace fatloader::fs {

namespace {

std::string toLowerAscii(std::string value) {
    std::transform(value.begin(), value.end(), value.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return value;
}

bool isWbfsSplitExtension(const std::string& lowerExt) {
    return lowerExt.size() == 5 &&
           lowerExt.rfind(".wbf", 0) == 0 &&
           std::isdigit(static_cast<unsigned char>(lowerExt[4])) != 0 &&
           lowerExt[4] != '0';
}

fs_std::path joinMount(const std::string& mountPoint, std::string_view subDir) {
    std::string_view rel = subDir;
    if (!rel.empty() && rel.front() == '/') {
        rel.remove_prefix(1);
    }
    return fs_std::path(mountPoint) / std::string(rel);
}

} // namespace

Fat32Scanner::Fat32Scanner(std::string usbMountPoint)
    : mountPoint_(std::move(usbMountPoint)) {}

bool Fat32Scanner::isMountAccessible() const {
    std::error_code ec;
    return fs_std::exists(mountPoint_, ec) && !ec &&
           fs_std::is_directory(mountPoint_, ec) && !ec;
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
    const fs_std::path base = joinMount(mountPoint_, config::kWiiUGamesDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) return;

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    if (ec) return;

    for (const auto& dir : baseIt) {
        ec.clear();
        if (!dir.is_directory(ec) || ec) continue;

        const fs_std::path codeDir = dir.path() / "code";
        const fs_std::path metaXml = dir.path() / "meta" / "meta.xml";
        std::error_code checkEc;
        if (!fs_std::is_directory(codeDir, checkEc) || checkEc) continue;
        checkEc.clear();
        if (!fs_std::is_regular_file(metaXml, checkEc) || checkEc) continue;

        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::LoadiineFolder;
        entry.title = dir.path().filename().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = codeDir.string();

        std::error_code recEc;
        fs_std::recursive_directory_iterator recIt(dir.path(), opts, recEc);
        if (!recEc) {
            for (const auto& f : recIt) {
                std::error_code fEc;
                if (!f.is_regular_file(fEc) || fEc) continue;
                fEc.clear();
                const auto sz = f.file_size(fEc);
                if (fEc) continue;
                entry.totalBytes += sz;
                entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
                if (toLowerAscii(f.path().extension().string()) == ".rpx") {
                    entry.parts.push_back(f.path().filename().string());
                }
            }
        }

        std::sort(entry.parts.begin(), entry.parts.end());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, entry.parts.size());
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiUWua(std::vector<GameEntry>& out) {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiUWuaDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) return;

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    if (ec) return;

    for (const auto& f : baseIt) {
        ec.clear();
        if (!f.is_regular_file(ec) || ec) continue;
        if (toLowerAscii(f.path().extension().string()) != ".wua") continue;
        ec.clear();
        const auto sz = f.file_size(ec);
        if (ec) continue;

        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::WuaArchive;
        entry.title = f.path().stem().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = f.path().string();
        entry.totalBytes = sz;
        entry.largestFileBytes = sz;
        entry.parts.push_back(f.path().filename().string());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, 1);
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiWbfs(std::vector<GameEntry>& out) {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiWbfsDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) return;

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    if (ec) return;

    for (const auto& dir : baseIt) {
        ec.clear();
        if (!dir.is_directory(ec) || ec) continue;

        GameEntry entry;
        entry.platform = Platform::Wii;
        entry.format = GameFormat::Wbfs;
        entry.title = dir.path().filename().string();
        entry.titleId = extractBracketId(entry.title);

        std::error_code subEc;
        fs_std::directory_iterator subIt(dir.path(), opts, subEc);
        if (subEc) continue;

        for (const auto& f : subIt) {
            std::error_code fEc;
            if (!f.is_regular_file(fEc) || fEc) continue;
            const auto ext = toLowerAscii(f.path().extension().string());
            if (ext == ".wbfs" || isWbfsSplitExtension(ext)) {
                fEc.clear();
                const auto sz = f.file_size(fEc);
                if (fEc) continue;
                entry.totalBytes += sz;
                entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
                entry.parts.push_back(f.path().filename().string());
                if (ext == ".wbfs") {
                    entry.rootPath = f.path().string();
                }
            }
        }

        if (!entry.parts.empty() && !entry.rootPath.empty()) {
            std::sort(entry.parts.begin(), entry.parts.end());
            entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes, entry.parts.size());
            out.push_back(std::move(entry));
        }
    }
}

void Fat32Scanner::scanWiiIso(std::vector<GameEntry>& out) {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiIsoDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) return;

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::recursive_directory_iterator baseIt(base, opts, ec);
    if (ec) return;

    for (const auto& f : baseIt) {
        ec.clear();
        if (!f.is_regular_file(ec) || ec) continue;
        if (toLowerAscii(f.path().extension().string()) != ".iso") continue;
        ec.clear();
        const auto sz = f.file_size(ec);
        if (ec) continue;

        const fs_std::path parent = f.path().parent_path();
        const bool isDirectlyInBase = (parent.lexically_normal() == base.lexically_normal());

        GameEntry entry;
        entry.platform = Platform::Wii;
        entry.format = GameFormat::Iso;
        entry.title = isDirectlyInBase ? f.path().stem().string() : parent.filename().string();
        entry.titleId = extractBracketId(entry.title);
        if (entry.titleId == "UNKN00") {
            entry.titleId = extractBracketId(f.path().stem().string());
        }
        entry.rootPath = f.path().string();
        entry.totalBytes = sz;
        entry.largestFileBytes = sz;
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
