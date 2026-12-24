import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { GameEntry, GameFormat, Platform } from '../types';
import {
  GIB,
  buildUsbPath,
  evaluateCompatibility,
  getCompatibilityLabel,
  validateTitleId,
} from '../utils/fat32';

interface AddGameModalProps {
  open: boolean;
  onClose: () => void;
  onAdd: (game: GameEntry) => void;
}

export function AddGameModal({ open, onClose, onAdd }: AddGameModalProps) {
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState<Platform>('wii');
  const [titleId, setTitleId] = useState('');
  const [format, setFormat] = useState<GameFormat>('wbfs');
  const [region, setRegion] = useState<'EUR' | 'USA' | 'JPN' | 'ALL'>('EUR');
  const [sizeGb, setSizeGb] = useState('3.2');
  const [splitPartsCount, setSplitPartsCount] = useState('1');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const parsedSizeGb = Number(sizeGb.replace(',', '.'));
  const totalBytes = Number.isFinite(parsedSizeGb) && parsedSizeGb > 0 ? Math.round(parsedSizeGb * GIB) : 0;
  const partsCount = Math.max(1, Number.parseInt(splitPartsCount, 10) || 1);
  const largestFileBytes = format === 'loadiine' ? Math.min(totalBytes, Math.round(1.6 * GIB)) : partsCount > 1 ? Math.ceil(totalBytes / partsCount) : totalBytes;
  const previewStatus = evaluateCompatibility(platform, format, largestFileBytes, partsCount);

  const handlePlatformChange = (next: Platform) => {
    setPlatform(next);
    setFormat(next === 'wiiu' ? 'loadiine' : 'wbfs');
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (!title.trim()) {
      nextErrors.title = 'Veuillez saisir le titre du jeu.';
    }
    const idCheck = validateTitleId(titleId, platform);
    if (!idCheck.valid && idCheck.error) {
      nextErrors.titleId = idCheck.error;
    }
    if (!Number.isFinite(parsedSizeGb) || parsedSizeGb < 0.1 || parsedSizeGb > 64) {
      nextErrors.sizeGb = 'Saisissez une taille comprise entre 0,1 et 64 Gio.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const cleanId = titleId.trim().toUpperCase();
    const cleanTitle = title.trim();
    const generatedParts =
      format === 'wbfs'
        ? Array.from({ length: partsCount }, (_, idx) => (idx === 0 ? `${cleanId}.wbfs` : `${cleanId}.wbf${idx}`))
        : format === 'iso'
        ? ['game.iso']
        : format === 'wua'
        ? [`${cleanId}.wua`]
        : ['game.rpx'];

    onAdd({
      id: `custom-${Date.now()}-${cleanId}`,
      title: cleanTitle,
      platform,
      titleId: cleanId,
      region,
      format,
      totalBytes,
      largestFileBytes,
      usbPath: buildUsbPath(platform, format, cleanTitle, cleanId),
      splitParts: generatedParts,
      coverAccent: platform === 'wiiu' ? '#009AC7' : '#334155',
      coverSymbol: platform === 'wiiu' ? 'cube' : 'disc',
      year: new Date().getFullYear(),
      publisher: 'Ajout manuel FAT32',
      players: '1–4',
      notes: 'Entrée ajoutée manuellement au catalogue et sauvegardée dans le navigateur.',
    });

    setTitle('');
    setTitleId('');
    setSizeGb('3.2');
    setSplitPartsCount('1');
    setErrors({});
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-game-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id="add-game-title" className="font-display text-lg font-bold text-slate-900">
            Ajouter un jeu au disque FAT32
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fenêtre d’ajout"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6" noValidate>
          <div>
            <label htmlFor="game-title" className="mb-1.5 block text-sm font-medium text-slate-800">
              Titre du jeu
            </label>
            <input
              id="game-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="ex. Kart Horizon Wii"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
            />
            {errors.title && <p className="mt-1 text-xs text-red-600">{errors.title}</p>}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="game-platform" className="mb-1.5 block text-sm font-medium text-slate-800">
                Plateforme
              </label>
              <select
                id="game-platform"
                value={platform}
                onChange={(e) => handlePlatformChange(e.target.value as Platform)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              >
                <option value="wii">Wii (vWii)</option>
                <option value="wiiu">Wii U</option>
              </select>
            </div>

            <div>
              <label htmlFor="game-format" className="mb-1.5 block text-sm font-medium text-slate-800">
                Format
              </label>
              <select
                id="game-format"
                value={format}
                onChange={(e) => setFormat(e.target.value as GameFormat)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              >
                {platform === 'wii' ? (
                  <>
                    <option value="wbfs">WBFS (.wbfs / .wbf1)</option>
                    <option value="iso">ISO (.iso)</option>
                  </>
                ) : (
                  <>
                    <option value="loadiine">Loadiine (code/content/meta)</option>
                    <option value="wua">Archive WUA (.wua)</option>
                  </>
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="game-title-id" className="mb-1.5 block text-sm font-medium text-slate-800">
                Title ID
              </label>
              <input
                id="game-title-id"
                type="text"
                value={titleId}
                onChange={(e) => setTitleId(e.target.value.toUpperCase())}
                placeholder={platform === 'wii' ? 'RMCE01' : 'ASCP01'}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 placeholder:text-slate-400 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              />
              {errors.titleId && <p className="mt-1 text-xs text-red-600">{errors.titleId}</p>}
            </div>

            <div>
              <label htmlFor="game-region" className="mb-1.5 block text-sm font-medium text-slate-800">
                Région
              </label>
              <select
                id="game-region"
                value={region}
                onChange={(e) => setRegion(e.target.value as 'EUR' | 'USA' | 'JPN' | 'ALL')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              >
                <option value="EUR">EUR (PAL)</option>
                <option value="USA">USA (NTSC-U)</option>
                <option value="JPN">JPN (NTSC-J)</option>
                <option value="ALL">Libre / Region-free</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="game-size" className="mb-1.5 block text-sm font-medium text-slate-800">
                Taille totale (Gio)
              </label>
              <input
                id="game-size"
                type="number"
                step="0.01"
                min="0.1"
                max="64"
                value={sizeGb}
                onChange={(e) => setSizeGb(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
              />
              {errors.sizeGb && <p className="mt-1 text-xs text-red-600">{errors.sizeGb}</p>}
            </div>

            {format === 'wbfs' && (
              <div>
                <label htmlFor="game-parts" className="mb-1.5 block text-sm font-medium text-slate-800">
                  Nombre de fichiers split
                </label>
                <select
                  id="game-parts"
                  value={splitPartsCount}
                  onChange={(e) => setSplitPartsCount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
                >
                  <option value="1">1 fichier (.wbfs)</option>
                  <option value="2">2 fichiers (.wbfs + .wbf1)</option>
                  <option value="3">3 fichiers (.wbfs → .wbf2)</option>
                </select>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <div className="flex items-center justify-between gap-2">
              <span>Statut FAT32 estimé</span>
              <span
                className={`font-semibold ${
                  previewStatus === 'compatible'
                    ? 'text-emerald-700'
                    : previewStatus === 'split_required'
                    ? 'text-amber-700'
                    : 'text-red-700'
                }`}
              >
                {getCompatibilityLabel(previewStatus)}
              </span>
            </div>
            <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
              {buildUsbPath(platform, format, title || 'Titre', titleId || 'ID0001')}
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#007BA1] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#006687] whitespace-nowrap shrink-0"
            >
              Enregistrer le jeu
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
