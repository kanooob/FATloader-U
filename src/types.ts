export type Platform = 'wiiu' | 'wii';

export type GameFormat = 'loadiine' | 'wua' | 'wbfs' | 'iso';

export type CompatibilityStatus = 'compatible' | 'split_required' | 'incompatible';

export type NavSection = 'launcher' | 'source' | 'diagnostics' | 'config' | 'simver';

export interface GameEntry {
  id: string;
  title: string;
  platform: Platform;
  titleId: string;
  region: 'EUR' | 'USA' | 'JPN' | 'ALL';
  format: GameFormat;
  /** Total game size in bytes */
  totalBytes: number;
  /** Largest single file size in bytes (critical for FAT32 4 GiB limit) */
  largestFileBytes: number;
  /** Path relative to the external FAT32 drive root */
  usbPath: string;
  /** Optional split files detected or generated */
  splitParts: string[];
  coverImage?: string;
  coverAccent?: string;
  coverSymbol?: 'kart' | 'shield' | 'planet' | 'wave' | 'mech' | 'disc' | 'star' | 'cube';
  year: number;
  publisher: string;
  players: string;
  /** True if imported directly from a user-selected local folder */
  isLocalImport?: boolean;
  notes?: string;
}

export interface LoaderConfig {
  /** SD card mount used by Aroma (.wuhb lives on sd:/wiiu/apps/fatloader_u/) */
  sdMountPoint: 'fs:/vol/external01';
  /** Secondary external USB FAT32 device mounted via libmocha / fatfs */
  usbMountPoint: 'usb_fat32:/' | 'usb01:/' | 'storage_usb01:/';
  vwiiForwarderId: string;
  vwiiLoaderName: 'USB Loader GX' | 'WiiFlow Lite' | 'Configurable USB Loader';
  environment: 'Aroma' | 'Tiramisu';
  fat32PatchMode: 'libmocha + fatfs (USB FAT32)' | 'ISFShax + USB-FAT32' | 'Mocha + Loadiine Redirect' | 'vWii Only (cIOS d2x v11)';
  splitSizeMode: '4gib-aligned' | '2gib-safe';
  autoSplitOnOver4Gb: boolean;
  splitBufferMb: 2 | 4 | 8;
  videoMode: 'Auto' | '1080p' | '720p' | '480p (vWii)';
  gamepadMirror: boolean;
  autoBootLast: boolean;
  enableDebugLog: boolean;
  language: 'fr' | 'en';
  clusterSizeKb: 32 | 64;
}

export type SimVerCategory = 'core' | 'fat32' | 'vwii' | 'packaging' | 'hardware';

export interface SimVerCriterion {
  id: string;
  category: SimVerCategory;
  label: string;
  detail: string;
  weight: 'major_gate' | 'minor' | 'patch';
  passed: boolean;
  autoEvaluated: boolean;
}

export interface HomebrewSourceFile {
  path: string;
  language: 'cpp' | 'cmake' | 'makefile' | 'xml' | 'sh' | 'dockerfile' | 'ini' | 'md' | 'txt' | 'json';
  description: string;
  content: string;
}
