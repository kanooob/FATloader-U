#include "fat32_scanner.hpp"
#include "config/loader_config.hpp"

#include <algorithm>
#include <cctype>
#include <filesystem>
#include <map>
#include <system_error>

namespace fs_std = std::filesystem;

namespace fatloader::fs {

namespace {

constexpr int kMaxScanDepth = 8;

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

bool isGenericPartExtension(const std::string& lowerExt) {
    if (lowerExt.size() < 7 || lowerExt.rfind(".part", 0) != 0) {
        return false;
    }
    for (std::size_t i = 5; i < lowerExt.size(); ++i) {
        if (std::isdigit(static_cast<unsigned char>(lowerExt[i])) == 0) {
            return false;
        }
    }
    return true;
}

bool isLikelyTitleId(const std::string& token) {
    if (token.size() == 6) {
        return std::all_of(token.begin(), token.end(), [](unsigned char c) {
            return std::isalnum(c) != 0;
        });
    }
    if (token.size() == 16) {
        return std::all_of(token.begin(), token.end(), [](unsigned char c) {
            return std::isxdigit(c) != 0;
        });
    }
    return false;
}

bool isLessIgnoreCase(const std::string& a, const std::string& b) {
    const std::size_t len = std::min(a.size(), b.size());
    for (std::size_t i = 0; i < len; ++i) {
        const unsigned char ca = static_cast<unsigned char>(std::tolower(static_cast<unsigned char>(a[i])));
        const unsigned char cb = static_cast<unsigned char>(std::tolower(static_cast<unsigned char>(b[i])));
        if (ca != cb) {
            return ca < cb;
        }
    }
    return a.size() < b.size();
}

std::string extractBracketIdHelper(const std::string& name) {
    std::string firstNonEmpty;
    std::size_t pos = 0;
    while (pos < name.size()) {
        const auto open = name.find('[', pos);
        if (open == std::string::npos) {
            break;
        }
        const auto close = name.find(']', open + 1);
        if (close == std::string::npos) {
            break;
        }
        if (close > open + 1) {
            std::string candidate = name.substr(open + 1, close - open - 1);
            if (isLikelyTitleId(candidate)) {
                return candidate;
            }
            if (firstNonEmpty.empty()) {
                firstNonEmpty = std::move(candidate);
            }
        }
        pos = close + 1;
    }
    return firstNonEmpty.empty() ? "UNKN00" : firstNonEmpty;
}

fs_std::path joinMount(const std::string& mountPoint, std::string_view subDir) {
    std::string_view rel = subDir;
    while (!rel.empty() && rel.front() == '/') {
        rel.remove_prefix(1);
    }
    while (!rel.empty() && rel.back() == '/') {
        rel.remove_suffix(1);
    }
    return fs_std::path(mountPoint) / std::string(rel);
}

void collectGenericPartSiblings(const fs_std::path& dir,
                                const std::string& stemLower,
                                std::uint64_t& totalBytes,
                                std::uint64_t& largestFileBytes,
                                std::vector<std::string>& parts) {
    std::error_code ec;
    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator it(dir, opts, ec);
    const fs_std::directory_iterator end;
    if (ec) {
        return;
    }

    for (; it != end; it.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        std::error_code fEc;
        if (!it->is_regular_file(fEc) || fEc) {
            continue;
        }
        const fs_std::path p = it->path();
        if (toLowerAscii(p.stem().string()) != stemLower) {
            continue;
        }
        const std::string ext = toLowerAscii(p.extension().string());
        if (!isGenericPartExtension(ext)) {
            continue;
        }
        fEc.clear();
        const std::uint64_t sz = it->file_size(fEc);
        if (fEc) {
            continue;
        }
        totalBytes += sz;
        largestFileBytes = std::max(largestFileBytes, sz);
        parts.push_back(p.filename().string());
    }
}

void scanWbfsFolder(const fs_std::path& dir, std::vector<GameEntry>& out) {
    std::error_code ec;
    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator it(dir, opts, ec);
    const fs_std::directory_iterator end;
    if (ec) {
        return;
    }

    const std::string folderTitle = dir.filename().string();
    std::map<std::string, GameEntry> groupedByStem;

    for (; it != end; it.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        std::error_code fEc;
        if (!it->is_regular_file(fEc) || fEc) {
            continue;
        }
        const fs_std::path p = it->path();
        const std::string ext = toLowerAscii(p.extension().string());
        if (ext != ".wbfs" && !isWbfsSplitExtension(ext)) {
            continue;
        }
        fEc.clear();
        const std::uint64_t sz = it->file_size(fEc);
        if (fEc) {
            continue;
        }

        const std::string stem = p.stem().string();
        const std::string stemKey = toLowerAscii(stem);
        auto& entry = groupedByStem[stemKey];
        if (entry.title.empty()) {
            entry.platform = Platform::Wii;
            entry.format = GameFormat::Wbfs;
            entry.title = folderTitle;
        }
        entry.totalBytes += sz;
        entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
        entry.parts.push_back(p.filename().string());
        if (ext == ".wbfs") {
            entry.rootPath = p.string();
        }
    }

    for (auto& [stemKey, entry] : groupedByStem) {
        (void)stemKey;
        if (entry.parts.empty() || entry.rootPath.empty()) {
            continue;
        }
        std::sort(entry.parts.begin(), entry.parts.end());
        entry.titleId = extractBracketIdHelper(entry.title);
        if (entry.titleId == "UNKN00") {
            const std::string rootStem = fs_std::path(entry.rootPath).stem().string();
            entry.titleId = extractBracketIdHelper(rootStem);
        }
        entry.status = (entry.largestFileBytes <= config::kFat32MaxFileBytes)
            ? Fat32Status::Ready
            : Fat32Status::SplitRequired;
        out.push_back(std::move(entry));
    }
}

} // namespace

Fat32Scanner::Fat32Scanner(std::string usbMountPoint)
    : mountPoint_(std::move(usbMountPoint)) {}

bool Fat32Scanner::isMountAccessible() const {
    if (mountPoint_.empty()) {
        return false;
    }
    std::error_code ec;
    const bool exists = fs_std::exists(mountPoint_, ec);
    if (ec || !exists) {
        return false;
    }
    ec.clear();
    return fs_std::is_directory(mountPoint_, ec) && !ec;
}

std::vector<GameEntry> Fat32Scanner::scanAll() const {
    std::vector<GameEntry> games;
    if (!isMountAccessible()) {
        return games;
    }

    scanWiiULoadiine(games);
    scanWiiUWua(games);
    scanWiiWbfs(games);
    scanWiiIso(games);

    std::sort(games.begin(), games.end(), [](const GameEntry& a, const GameEntry& b) {
        return isLessIgnoreCase(a.title, b.title);
    });
    return games;
}

void Fat32Scanner::scanWiiULoadiine(std::vector<GameEntry>& out) const {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiUGamesDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) {
        return;
    }

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    const fs_std::directory_iterator end;
    if (ec) {
        return;
    }

    for (; baseIt != end; baseIt.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        std::error_code dirEc;
        if (!baseIt->is_directory(dirEc) || dirEc) {
            continue;
        }

        const fs_std::path gameDir = baseIt->path();
        const fs_std::path codeDir = gameDir / "code";
        const fs_std::path metaXml = gameDir / "meta" / "meta.xml";
        std::error_code checkEc;
        if (!fs_std::is_directory(codeDir, checkEc) || checkEc) {
            continue;
        }
        checkEc.clear();
        if (!fs_std::is_regular_file(metaXml, checkEc) || checkEc) {
            continue;
        }

        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::LoadiineFolder;
        entry.title = gameDir.filename().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = codeDir.string();

        std::error_code recEc;
        fs_std::recursive_directory_iterator recIt(gameDir, opts, recEc);
        const fs_std::recursive_directory_iterator recEnd;
        if (!recEc) {
            for (; recIt != recEnd; recIt.increment(recEc)) {
                if (recEc) {
                    recEc.clear();
                    break;
                }
                if (recIt.depth() > kMaxScanDepth) {
                    recIt.disable_recursion_pending();
                    continue;
                }
                std::error_code fEc;
                if (!recIt->is_regular_file(fEc) || fEc) {
                    continue;
                }
                fEc.clear();
                const std::uint64_t sz = recIt->file_size(fEc);
                if (fEc) {
                    continue;
                }
                entry.totalBytes += sz;
                entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
                if (toLowerAscii(recIt->path().extension().string()) == ".rpx") {
                    entry.parts.push_back(recIt->path().filename().string());
                }
            }
        }

        if (entry.parts.empty()) {
            continue; // Exclut les dossiers Loadiine incomplets sans executable .rpx
        }
        std::sort(entry.parts.begin(), entry.parts.end());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes);
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiUWua(std::vector<GameEntry>& out) const {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiUWuaDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) {
        return;
    }

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    const fs_std::directory_iterator end;
    if (ec) {
        return;
    }

    for (; baseIt != end; baseIt.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        std::error_code fEc;
        if (!baseIt->is_regular_file(fEc) || fEc) {
            continue;
        }
        const fs_std::path p = baseIt->path();
        if (toLowerAscii(p.extension().string()) != ".wua") {
            continue;
        }
        fEc.clear();
        const std::uint64_t sz = baseIt->file_size(fEc);
        if (fEc) {
            continue;
        }

        GameEntry entry;
        entry.platform = Platform::WiiU;
        entry.format = GameFormat::WuaArchive;
        entry.title = p.stem().string();
        entry.titleId = extractBracketId(entry.title);
        entry.rootPath = p.string();
        entry.totalBytes = sz;
        entry.largestFileBytes = sz;
        entry.parts.push_back(p.filename().string());

        collectGenericPartSiblings(base, toLowerAscii(entry.title), entry.totalBytes, entry.largestFileBytes, entry.parts);
        std::sort(entry.parts.begin(), entry.parts.end());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes);
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiWbfs(std::vector<GameEntry>& out) const {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiWbfsDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) {
        return;
    }

    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::directory_iterator baseIt(base, opts, ec);
    const fs_std::directory_iterator end;
    if (ec) {
        return;
    }

    std::map<std::string, GameEntry> rootWbfs;

    for (; baseIt != end; baseIt.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        std::error_code entryEc;
        if (baseIt->is_directory(entryEc) && !entryEc) {
            scanWbfsFolder(baseIt->path(), out);
            continue;
        }

        // Supporte aussi les fichiers .wbfs/.wbf1 places directement dans /wbfs/
        entryEc.clear();
        if (!baseIt->is_regular_file(entryEc) || entryEc) {
            continue;
        }
        const fs_std::path p = baseIt->path();
        const std::string ext = toLowerAscii(p.extension().string());
        if (ext != ".wbfs" && !isWbfsSplitExtension(ext)) {
            continue;
        }
        entryEc.clear();
        const std::uint64_t sz = baseIt->file_size(entryEc);
        if (entryEc) {
            continue;
        }
        const std::string stem = p.stem().string();
        auto& entry = rootWbfs[toLowerAscii(stem)];
        if (entry.title.empty()) {
            entry.platform = Platform::Wii;
            entry.format = GameFormat::Wbfs;
            entry.title = stem;
            entry.titleId = extractBracketId(stem);
        }
        entry.totalBytes += sz;
        entry.largestFileBytes = std::max(entry.largestFileBytes, sz);
        entry.parts.push_back(p.filename().string());
        if (ext == ".wbfs") {
            entry.rootPath = p.string();
        }
    }

    for (auto& [key, entry] : rootWbfs) {
        (void)key;
        if (entry.parts.empty() || entry.rootPath.empty()) {
            continue;
        }
        std::sort(entry.parts.begin(), entry.parts.end());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes);
        out.push_back(std::move(entry));
    }
}

void Fat32Scanner::scanWiiIso(std::vector<GameEntry>& out) const {
    const fs_std::path base = joinMount(mountPoint_, config::kWiiIsoDir);
    std::error_code ec;
    if (!fs_std::is_directory(base, ec) || ec) {
        return;
    }

    const fs_std::path baseNorm = base.lexically_normal();
    const auto opts = fs_std::directory_options::skip_permission_denied;
    fs_std::recursive_directory_iterator baseIt(base, opts, ec);
    const fs_std::recursive_directory_iterator end;
    if (ec) {
        return;
    }

    for (; baseIt != end; baseIt.increment(ec)) {
        if (ec) {
            ec.clear();
            break;
        }
        if (baseIt.depth() > kMaxScanDepth) {
            baseIt.disable_recursion_pending();
            continue;
        }
        std::error_code fEc;
        if (!baseIt->is_regular_file(fEc) || fEc) {
            continue;
        }
        const fs_std::path p = baseIt->path();
        if (toLowerAscii(p.extension().string()) != ".iso") {
            continue;
        }
        fEc.clear();
        const std::uint64_t sz = baseIt->file_size(fEc);
        if (fEc) {
            continue;
        }

        const fs_std::path parent = p.parent_path();
        const bool isDirectlyInBase = (parent.lexically_normal() == baseNorm);

        GameEntry entry;
        entry.platform = Platform::Wii;
        entry.format = GameFormat::Iso;
        entry.title = isDirectlyInBase ? p.stem().string() : parent.filename().string();
        entry.titleId = extractBracketId(entry.title);
        if (entry.titleId == "UNKN00") {
            entry.titleId = extractBracketId(p.stem().string());
        }
        entry.rootPath = p.string();
        entry.totalBytes = sz;
        entry.largestFileBytes = sz;
        entry.parts.push_back(p.filename().string());

        collectGenericPartSiblings(parent, toLowerAscii(p.stem().string()), entry.totalBytes, entry.largestFileBytes, entry.parts);
        std::sort(entry.parts.begin(), entry.parts.end());
        entry.status = evaluateFat32Safety(entry.format, entry.largestFileBytes);
        out.push_back(std::move(entry));
    }
}

Fat32Status Fat32Scanner::evaluateFat32Safety(GameFormat format,
                                              std::uint64_t largestFileBytes) {
    if (largestFileBytes <= config::kFat32MaxFileBytes) {
        return Fat32Status::Ready;
    }
    if (format == GameFormat::LoadiineFolder) {
        return Fat32Status::Incompatible;
    }
    // Tout fichier individuel > 4 Gio - 1 o viole la limite physique FAT32
    return Fat32Status::SplitRequired;
}

std::string Fat32Scanner::extractBracketId(const std::string& name) {
    return extractBracketIdHelper(name);
}

} // namespace fatloader::fs
