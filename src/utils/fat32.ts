import type { CompatibilityStatus, GameEntry, GameFormat, Platform } from '../types';

/** Hard FAT32 single-file limit: 2^32 - 1 bytes (4 GiB - 1 byte) */
export const FAT32_MAX_FILE_BYTES = 4_294_967_295;

/**
 * Standard Wii WBFS split boundary aligned to 32 KiB sectors:
 * 4 GiB - 32 KiB = 4 294 934 528 bytes (used by wit, Wii Backup Manager, USB Loader GX).
 */
export const WBFS_SPLIT_4GIB_BYTES = 4_294_934_528;

/** Conservative 2 GiB split option for older tools/devices */
export const WBFS_SPLIT_2GIB_BYTES = 2_147_450_880;

/** 1 GiB in bytes */
export const GIB = 1024 * 1024 * 1024;
/** 1 MiB in bytes */
export const MIB = 1024 * 1024;

export interface SplitChunk {
  filename: string;
  bytes: number;
  startOffset: number;
  endOffset: number;
}

export interface SplitCalculation {
  totalBytes: number;
  splitLimitBytes: number;
  needsSplit: boolean;
  chunkCount: number;
  chunks: SplitChunk[];
  clusterSizeKb: 32 | 64;
  wastedSlackBytes: number;
  recommendedCommand: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 o';
  if (bytes < 1024) return `${Math.round(bytes)} o`;
  if (bytes < MIB) return `${(bytes / 1024).toFixed(1).replace('.', ',')} Kio`;
  if (bytes < GIB) return `${(bytes / MIB).toFixed(1).replace('.', ',')} Mio`;
  return `${(bytes / GIB).toFixed(2).replace('.', ',')} Gio`;
}

export function validateTitleId(titleId: string, platform: Platform): { valid: boolean; error?: string } {
  const cleaned = titleId.trim().toUpperCase();
  if (!cleaned) {
    return { valid: false, error: 'Le Title ID est obligatoire.' };
  }
  if (platform === 'wii') {
    if (!/^[A-Z0-9]{6}$/.test(cleaned)) {
      return { valid: false, error: 'Un Title ID Wii contient exactement 6 caractères alphanumériques (ex. RMCE01).' };
    }
    return { valid: true };
  }
  // Wii U accepts either 6-char Game ID (ex. WUPP01) or 16-hex Title ID (ex. 000500001010ED00)
  if (/^[A-Z0-9]{6}$/.test(cleaned) || /^0005000[0-9A-F]{9}$/.test(cleaned)) {
    return { valid: true };
  }
  return {
    valid: false,
    error: 'Utilisez un ID 6 caractères (ex. ALZE01) ou un Title ID hexadécimal 16 caractères (ex. 00050000101C9500).',
  };
}

export function sanitizeFolderName(title: string, titleId: string): string {
  const cleanTitle = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 _-]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const safeId = titleId.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return `${cleanTitle || 'Titre'} [${safeId || 'UNKN00'}]`;
}

export function buildUsbPath(platform: Platform, format: GameFormat, title: string, titleId: string): string {
  const folder = sanitizeFolderName(title, titleId);
  const safeId = titleId.trim().toUpperCase();
  if (platform === 'wiiu') {
    if (format === 'wua') {
      return `usb:/wiiu/roms/${safeId}.wua`;
    }
    return `usb:/wiiu/games/${folder}/code/`;
  }
  if (format === 'iso') {
    return `usb:/games/${folder}/game.iso`;
  }
  return `usb:/wbfs/${folder}/${safeId}.wbfs`;
}

export function evaluateCompatibility(
  platform: Platform,
  format: GameFormat,
  largestFileBytes: number,
  splitPartsCount: number
): CompatibilityStatus {
  if (largestFileBytes <= FAT32_MAX_FILE_BYTES) {
    return 'compatible';
  }
  // Loadiine folders contain many small files; if a single .app/.cpk exceeds 4 GiB it cannot live on FAT32
  if (format === 'loadiine') {
    return 'incompatible';
  }
  // WBFS and WUA can be split into parts when properly prepared
  if (format === 'wbfs') {
    return splitPartsCount > 1 ? 'compatible' : 'split_required';
  }
  if (format === 'iso') {
    return 'split_required';
  }
  // Single monolithic .wua > 4 GiB requires extraction to Loadiine or NTFS/WFS
  if (platform === 'wiiu' && format === 'wua') {
    return 'split_required';
  }
  return 'incompatible';
}

export function getCompatibilityLabel(status: CompatibilityStatus): string {
  switch (status) {
    case 'compatible':
      return 'Prêt FAT32';
    case 'split_required':
      return 'Découpage 4 Gio requis';
    case 'incompatible':
      return 'Incompatible FAT32';
  }
}

export function calculateFat32Split(
  totalBytes: number,
  titleId: string,
  format: GameFormat,
  splitMode: '4gib-aligned' | '2gib-safe' = '4gib-aligned',
  clusterSizeKb: 32 | 64 = 32
): SplitCalculation {
  const safeTotal = Math.max(0, Math.floor(totalBytes));
  const splitLimitBytes = splitMode === '2gib-safe' ? WBFS_SPLIT_2GIB_BYTES : WBFS_SPLIT_4GIB_BYTES;
  const safeId = (titleId || 'RMCE01').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16) || 'GAME01';
  const baseExt = format === 'wua' ? '.wua' : format === 'iso' ? '.iso' : '.wbfs';

  if (safeTotal === 0) {
    return {
      totalBytes: 0,
      splitLimitBytes,
      needsSplit: false,
      chunkCount: 0,
      chunks: [],
      clusterSizeKb,
      wastedSlackBytes: 0,
      recommendedCommand: '',
    };
  }

  const needsSplit = safeTotal > FAT32_MAX_FILE_BYTES;
  const chunkCount = needsSplit ? Math.ceil(safeTotal / splitLimitBytes) : 1;
  const clusterBytes = clusterSizeKb * 1024;
  const chunks: SplitChunk[] = [];
  let wastedSlackBytes = 0;

  for (let i = 0; i < chunkCount; i++) {
    const startOffset = i * splitLimitBytes;
    const endOffset = Math.min(safeTotal, startOffset + splitLimitBytes);
    const bytes = endOffset - startOffset;
    const ext = i === 0 ? baseExt : format === 'wbfs' ? `.wbf${i}` : `.part${String(i).padStart(2, '0')}`;
    const filename = `${safeId}${ext}`;
    chunks.push({ filename, bytes, startOffset, endOffset });

    const remainder = bytes % clusterBytes;
    if (remainder !== 0) {
      wastedSlackBytes += clusterBytes - remainder;
    }
  }

  const recommendedCommand = needsSplit
    ? format === 'wbfs' || format === 'iso'
      ? `wit copy --split --split-size=${splitMode === '2gib-safe' ? '2G' : '4294934528'} "${safeId}${baseExt}" "usb:/wbfs/%T [%I]/%I.wbfs"`
      : `cdecrypt "${safeId}.wua" "usb:/wiiu/games/Titre [${safeId}]/"`
    : `cp "${safeId}${baseExt}" "${format === 'wua' ? 'usb:/wiiu/roms/' : `usb:/wbfs/Titre [${safeId}]/`}${safeId}${baseExt}"`;

  return {
    totalBytes: safeTotal,
    splitLimitBytes,
    needsSplit,
    chunkCount,
    chunks,
    clusterSizeKb,
    wastedSlackBytes,
    recommendedCommand,
  };
}

/**
 * Returns the chunk extension for a given file index matching FAT32 / Wii Backup Manager conventions.
 */
export function getSplitExtension(format: GameFormat, index: number): string {
  const baseExt = format === 'wua' ? '.wua' : format === 'iso' ? '.iso' : '.wbfs';
  if (index === 0) return baseExt;
  if (format === 'wbfs') return `.wbf${index}`;
  return `.part${String(index).padStart(2, '0')}`;
}

/**
 * Transforms a game entry whose file exceeds 4 GiB into a FAT32-ready split entry.
 * Wii ISO images are normalized to WBFS split segments (.wbfs + .wbf1...) for vWii loaders.
 */
export function applyAutoSplitToGame(
  game: GameEntry,
  splitMode: '4gib-aligned' | '2gib-safe' = '4gib-aligned',
  clusterSizeKb: 32 | 64 = 32
): GameEntry {
  const targetFormat: GameFormat = game.format === 'iso' ? 'wbfs' : game.format;
  const calc = calculateFat32Split(game.totalBytes, game.titleId, targetFormat, splitMode, clusterSizeKb);
  if (!calc.needsSplit || calc.chunks.length === 0) {
    return game;
  }
  const largestChunk = calc.chunks.reduce((max, c) => Math.max(max, c.bytes), 0);
  const newUsbPath =
    game.platform === 'wii' && game.format === 'iso'
      ? buildUsbPath('wii', 'wbfs', game.title, game.titleId)
      : game.usbPath;

  return {
    ...game,
    format: targetFormat,
    largestFileBytes: largestChunk,
    splitParts: calc.chunks.map((c) => c.filename),
    usbPath: newUsbPath,
    notes: `Découpé automatiquement en ${calc.chunkCount} segments alignés (${calc.chunks.map((c) => c.filename).join(', ')}) sous la limite FAT32 de 4 Gio.`,
  };
}

export interface ImportedFileDescriptor {
  relativePath: string;
  size: number;
}

/**
 * Pure parser converting a directory listing (from <input webkitdirectory> or tests)
 * into structured Wii / Wii U GameEntry records with FAT32 compatibility checks.
 */
export function parseDirectoryFilesToGames(files: ImportedFileDescriptor[]): GameEntry[] {
  const groups = new Map<
    string,
    {
      platform: Platform;
      format: GameFormat;
      title: string;
      titleId: string;
      totalBytes: number;
      largestFileBytes: number;
      splitParts: string[];
      usbPath: string;
    }
  >();

  for (const file of files) {
    const norm = file.relativePath.replace(/\\/g, '/');
    const lower = norm.toLowerCase();
    const parts = norm.split('/').filter(Boolean);
    const filename = parts[parts.length - 1] || norm;

    // 1. Wii WBFS or split chunks (.wbfs, .wbf1, .wbf2...)
    const wbfsIdMatch = filename.match(/^([A-Z0-9]{6})\.wbf([s1-9])$/i);
    const isWbfsExt = /\.wbf([s1-9])$/i.test(lower);
    if (wbfsIdMatch || isWbfsExt) {
      const parentName = parts.length >= 2 ? parts[parts.length - 2] : '';
      const parentBracketMatch = parentName.match(/\[([A-Z0-9]{6})\]/i);
      const stem = filename.replace(/\.wbf[s1-9]$/i, '');
      const id = wbfsIdMatch
        ? wbfsIdMatch[1].toUpperCase()
        : parentBracketMatch
        ? parentBracketMatch[1].toUpperCase()
        : stem.replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase().padEnd(6, '0');
      const displayParent = parentName || id;
      const cleanTitle = displayParent.replace(/\s*\[[A-Z0-9]{6}\]\s*/i, '').trim() || id;
      const key = `wii-wbfs-${id}`;
      const existing = groups.get(key);
      if (existing) {
        existing.totalBytes += file.size;
        existing.largestFileBytes = Math.max(existing.largestFileBytes, file.size);
        existing.splitParts.push(filename);
        if (lower.endsWith('.wbfs')) {
          existing.usbPath = `usb:/wbfs/${displayParent}/${filename}`;
        }
      } else {
        groups.set(key, {
          platform: 'wii',
          format: 'wbfs',
          title: cleanTitle,
          titleId: id,
          totalBytes: file.size,
          largestFileBytes: file.size,
          splitParts: [filename],
          usbPath: `usb:/wbfs/${displayParent}/${lower.endsWith('.wbfs') ? filename : `${stem}.wbfs`}`,
        });
      }
      continue;
    }

    // 2. Wii ISO files
    if (lower.endsWith('.iso')) {
      const bracketMatch = norm.match(/\[([A-Z0-9]{6})\]/i);
      const id = bracketMatch ? bracketMatch[1].toUpperCase() : filename.replace(/\.iso$/i, '').replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase().padEnd(6, '0');
      const parentName = parts.length >= 2 ? parts[parts.length - 2] : filename.replace(/\.iso$/i, '');
      const cleanTitle = parentName.replace(/\s*\[[A-Z0-9]{6}\]\s*/i, '').trim() || filename;
      const key = `wii-iso-${id}-${filename}`;
      groups.set(key, {
        platform: 'wii',
        format: 'iso',
        title: cleanTitle,
        titleId: id,
        totalBytes: file.size,
        largestFileBytes: file.size,
        splitParts: [filename],
        usbPath: `usb:/games/${parentName}/${filename}`,
      });
      continue;
    }

    // 3. Wii U WUA archives
    if (lower.endsWith('.wua')) {
      const base = filename.replace(/\.wua$/i, '');
      const bracketMatch = base.match(/\[([A-Z0-9]{6,16})\]/i);
      const id = bracketMatch ? bracketMatch[1].toUpperCase() : base.replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase().padEnd(6, '0');
      const key = `wiiu-wua-${id}-${base}`;
      groups.set(key, {
        platform: 'wiiu',
        format: 'wua',
        title: base.replace(/\s*\[[A-Z0-9]{6,16}\]\s*/i, '').trim() || base,
        titleId: id,
        totalBytes: file.size,
        largestFileBytes: file.size,
        splitParts: [filename],
        usbPath: `usb:/wiiu/roms/${filename}`,
      });
      continue;
    }

    // 4. Wii U Loadiine folder structure (*/code/*.rpx or */meta/meta.xml or */content/*)
    const loadiineIdx = parts.findIndex((p) => {
      const lp = p.toLowerCase();
      return lp === 'code' || lp === 'content' || lp === 'meta';
    });
    if (loadiineIdx > 0) {
      const gameFolder = parts[loadiineIdx - 1];
      const bracketMatch = gameFolder.match(/\[([A-Z0-9]{6,16})\]/i);
      const id = bracketMatch ? bracketMatch[1].toUpperCase() : gameFolder.replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase().padEnd(6, '0');
      const cleanTitle = gameFolder.replace(/\s*\[[A-Z0-9]{6,16}\]\s*/i, '').trim() || gameFolder;
      const key = `wiiu-loadiine-${gameFolder}`;
      const existing = groups.get(key);
      if (existing) {
        existing.totalBytes += file.size;
        existing.largestFileBytes = Math.max(existing.largestFileBytes, file.size);
        if (lower.endsWith('.rpx') && !existing.splitParts.includes(filename)) {
          existing.splitParts.push(filename);
        }
      } else {
        groups.set(key, {
          platform: 'wiiu',
          format: 'loadiine',
          title: cleanTitle,
          titleId: id,
          totalBytes: file.size,
          largestFileBytes: file.size,
          splitParts: lower.endsWith('.rpx') ? [filename] : [],
          usbPath: `usb:/wiiu/games/${gameFolder}/code/`,
        });
      }
    }
  }

  return Array.from(groups.values()).map((g, idx) => {
    const regionCode = g.titleId.length === 6 ? g.titleId[3] : '';
    const region: GameEntry['region'] =
      regionCode === 'P' || regionCode === 'D' || regionCode === 'F' || regionCode === 'X'
        ? 'EUR'
        : regionCode === 'E'
        ? 'USA'
        : regionCode === 'J'
        ? 'JPN'
        : 'ALL';

    return {
      id: `import-${Date.now()}-${idx}-${g.titleId}`,
      title: g.title,
      platform: g.platform,
      titleId: g.titleId,
      region,
      format: g.format,
      totalBytes: g.totalBytes,
      largestFileBytes: g.largestFileBytes,
      usbPath: g.usbPath,
      splitParts: g.splitParts.sort(),
      coverAccent: g.platform === 'wiiu' ? '#009AC7' : '#334155',
      coverSymbol: g.platform === 'wiiu' ? 'cube' : 'disc',
      year: new Date().getFullYear(),
      publisher: 'Import USB local',
      players: '—',
      isLocalImport: true,
      notes: 'Détecté depuis votre périphérique local via analyse du navigateur.',
    };
  });
}
