import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FAT32_MAX_FILE_BYTES,
  WBFS_SPLIT_4GIB_BYTES,
  GIB,
  applyAutoSplitToGame,
  calculateFat32Split,
  evaluateCompatibility,
  getSplitExtension,
  parseDirectoryFilesToGames,
  sanitizeFolderName,
  validateTitleId,
} from './fat32';

test('validateTitleId enforces Wii 6-char and Wii U 6-char or 16-hex formats', () => {
  assert.equal(validateTitleId('RMCE01', 'wii').valid, true);
  assert.equal(validateTitleId('RMCE', 'wii').valid, false);
  assert.equal(validateTitleId('ASCP01', 'wiiu').valid, true);
  assert.equal(validateTitleId('00050000101C9500', 'wiiu').valid, true);
  assert.equal(validateTitleId('BAD', 'wiiu').valid, false);
});

test('sanitizeFolderName strips accents and keeps bracketed Title ID', () => {
  assert.equal(sanitizeFolderName('Chroniques de la Vallée!', 'cvep01'), 'Chroniques de la Vallee [CVEP01]');
});

test('evaluateCompatibility enforces FAT32 4 GiB limit accurately', () => {
  assert.equal(evaluateCompatibility('wii', 'wbfs', FAT32_MAX_FILE_BYTES, 1), 'compatible');
  assert.equal(evaluateCompatibility('wii', 'wbfs', FAT32_MAX_FILE_BYTES + 1, 2), 'compatible');
  assert.equal(evaluateCompatibility('wii', 'wbfs', FAT32_MAX_FILE_BYTES + 1, 1), 'split_required');
  assert.equal(evaluateCompatibility('wiiu', 'loadiine', FAT32_MAX_FILE_BYTES + 1024, 1), 'incompatible');
  assert.equal(evaluateCompatibility('wii', 'iso', 7.92 * GIB, 1), 'split_required');
});

test('calculateFat32Split computes 32 KiB-aligned WBFS chunks for dual-layer Wii DVD', () => {
  const dualLayer = Math.round(7.92 * GIB);
  const res = calculateFat32Split(dualLayer, 'RBDP01', 'wbfs', '4gib-aligned', 32);
  assert.equal(res.needsSplit, true);
  assert.equal(res.chunkCount, 2);
  assert.equal(res.chunks[0].filename, 'RBDP01.wbfs');
  assert.equal(res.chunks[0].bytes, WBFS_SPLIT_4GIB_BYTES);
  assert.equal(res.chunks[1].filename, 'RBDP01.wbf1');
  assert.equal(res.chunks[0].bytes + res.chunks[1].bytes, dualLayer);
  assert.equal(res.chunks[0].bytes % (32 * 1024), 0);
});

test('parseDirectoryFilesToGames groups split WBFS parts and Loadiine structures', () => {
  const games = parseDirectoryFilesToGames([
    { relativePath: 'wbfs/Nebula Odyssey [RNBP01]/RNBP01.wbfs', size: WBFS_SPLIT_4GIB_BYTES },
    { relativePath: 'wbfs/Nebula Odyssey [RNBP01]/RNBP01.wbf1', size: 400_000_000 },
    { relativePath: 'wiiu/games/Sky Kart [ASCP01]/code/turbo.rpx', size: 120_000_000 },
    { relativePath: 'wiiu/games/Sky Kart [ASCP01]/meta/meta.xml', size: 2_048 },
  ]);

  assert.equal(games.length, 2);
  const wii = games.find((g) => g.titleId === 'RNBP01');
  assert.ok(wii);
  assert.equal(wii.platform, 'wii');
  assert.deepEqual(wii.splitParts, ['RNBP01.wbf1', 'RNBP01.wbfs']);
  assert.equal(wii.totalBytes, WBFS_SPLIT_4GIB_BYTES + 400_000_000);

  const wiiu = games.find((g) => g.titleId === 'ASCP01');
  assert.ok(wiiu);
  assert.equal(wiiu.platform, 'wiiu');
  assert.equal(wiiu.format, 'loadiine');
});

test('applyAutoSplitToGame converts oversized Wii ISO into FAT32-ready WBFS split chunks', () => {
  assert.equal(getSplitExtension('wbfs', 0), '.wbfs');
  assert.equal(getSplitExtension('wbfs', 1), '.wbf1');
  assert.equal(getSplitExtension('wua', 1), '.part01');

  const dualLayer = Math.round(7.92 * GIB);
  const split = applyAutoSplitToGame(
    {
      id: 't1',
      title: 'Bataille des Îles',
      platform: 'wii',
      titleId: 'RBDP01',
      region: 'EUR',
      format: 'iso',
      totalBytes: dualLayer,
      largestFileBytes: dualLayer,
      usbPath: 'usb:/games/Bataille des Iles [RBDP01]/game.iso',
      splitParts: ['game.iso'],
      year: 2008,
      publisher: 'Test',
      players: '1-4',
    },
    '4gib-aligned',
    32
  );

  assert.equal(split.format, 'wbfs');
  assert.deepEqual(split.splitParts, ['RBDP01.wbfs', 'RBDP01.wbf1']);
  assert.equal(split.largestFileBytes, WBFS_SPLIT_4GIB_BYTES);
  assert.equal(evaluateCompatibility(split.platform, split.format, split.largestFileBytes, split.splitParts.length), 'compatible');
  assert.match(split.usbPath, /^usb:\/wbfs\//);
});

test('parseDirectoryFilesToGames groups non-6-char .wbf1 parts and detects region from index 3', () => {
  const games = parseDirectoryFilesToGames([
    { relativePath: 'wbfs/Bataille des Iles [RBDP01]/bataille.wbfs', size: WBFS_SPLIT_4GIB_BYTES },
    { relativePath: 'wbfs/Bataille des Iles [RBDP01]/bataille.wbf1', size: 500_000_000 },
    { relativePath: 'wbfs/Star Racer [RSRE01]/RSRE01.wbfs', size: 900_000_000 },
    { relativePath: 'wbfs/Tokyo Drift [RTDJ01]/RTDJ01.wbfs', size: 800_000_000 },
  ]);

  assert.equal(games.length, 3);
  const eur = games.find((g) => g.titleId === 'RBDP01');
  assert.ok(eur);
  assert.equal(eur.region, 'EUR');
  assert.equal(eur.splitParts.length, 2);
  assert.equal(eur.totalBytes, WBFS_SPLIT_4GIB_BYTES + 500_000_000);

  assert.equal(games.find((g) => g.titleId === 'RSRE01')?.region, 'USA');
  assert.equal(games.find((g) => g.titleId === 'RTDJ01')?.region, 'JPN');
});

test('applyAutoSplitToGame leaves files <= 4 GiB unchanged', () => {
  const smallGame = {
    id: 'small-1',
    title: 'Small Game',
    platform: 'wii' as const,
    titleId: 'SMLE01',
    region: 'USA' as const,
    format: 'wbfs' as const,
    totalBytes: 800_000_000,
    largestFileBytes: 800_000_000,
    usbPath: 'usb:/wbfs/Small Game [SMLE01]/SMLE01.wbfs',
    splitParts: ['SMLE01.wbfs'],
    year: 2010,
    publisher: 'Test',
    players: '1',
  };
  assert.equal(applyAutoSplitToGame(smallGame, '4gib-aligned', 32), smallGame);
});

