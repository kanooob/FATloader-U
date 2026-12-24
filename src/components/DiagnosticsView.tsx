import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Download, HardDrive, Info, Scissors } from 'lucide-react';
import type { GameEntry, GameFormat, LoaderConfig } from '../types';
import {
  FAT32_MAX_FILE_BYTES,
  GIB,
  WBFS_SPLIT_2GIB_BYTES,
  WBFS_SPLIT_4GIB_BYTES,
  calculateFat32Split,
  formatBytes,
  getSplitExtension,
} from '../utils/fat32';

interface DiagnosticsViewProps {
  config: LoaderConfig;
  prefillGame: GameEntry | null;
  onClearPrefill: () => void;
}

const PREREQUISITES = [
  {
    id: 'sd-aroma',
    title: 'Carte SD Wii U formatée en FAT32 MBR (Aroma)',
    detail: 'La Wii U n’utilise PAS son format chiffré (WFS) sur la carte SD : elle exige du FAT32 (clusters 32 Kio). Copiez fatloader_u.wuhb dans sd:/wiiu/apps/fatloader_u/.',
  },
  {
    id: 'usb-fat32-mbr',
    title: 'Second périphérique USB externe en FAT32 MBR',
    detail: 'Distinct de la carte SD : formatez le disque externe en FAT32 (GUIFormat, Rufus ou fat32format au-delà de 32 Go) pour stocker /wiiu/games et /wbfs.',
  },
  {
    id: 'y-cable',
    title: 'Câble Y USB ou alimentation externe',
    detail: 'Les ports USB de la Wii U ne fournissent que 500 mA. Un disque mécanique 2,5" sans câble Y peut décrocher pendant le découpage ou le chargement.',
  },
  {
    id: 'vwii-cios',
    title: 'cIOS d2x v11 + Forwarder UNEO en mode vWii',
    detail: 'Pour les jeux Wii (.wbfs/.iso), la console redémarre en mode vWii et confie le montage FAT32 à USB Loader GX ou WiiFlow Lite.',
  },
];

export function DiagnosticsView({ config, prefillGame, onClearPrefill }: DiagnosticsViewProps) {
  const [sizeGb, setSizeGb] = useState('7.92');
  const [titleId, setTitleId] = useState('RBDP01');
  const [format, setFormat] = useState<GameFormat>('wbfs');
  const [clusterKb, setClusterKb] = useState<32 | 64>(config.clusterSizeKb);
  const [splitMode, setSplitMode] = useState<'4gib-aligned' | '2gib-safe'>(config.splitSizeMode);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const [selectedLocalFile, setSelectedLocalFile] = useState<File | null>(null);
  const [slicerMsg, setSlicerMsg] = useState<string | null>(null);
  const slicerInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [checkedPrereqs, setCheckedPrereqs] = useState<Record<string, boolean>>({
    'sd-aroma': true,
    'usb-fat32-mbr': false,
    'y-cable': false,
    'vwii-cios': false,
  });

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!prefillGame) return;
    setSizeGb((prefillGame.totalBytes / GIB).toFixed(2));
    setTitleId(prefillGame.titleId);
    setFormat(
      prefillGame.format === 'iso'
        ? 'wbfs'
        : prefillGame.format === 'loadiine'
        ? 'wua'
        : prefillGame.format
    );
    onClearPrefill();
  }, [prefillGame, onClearPrefill]);

  const totalBytes = useMemo(() => {
    const val = Number(sizeGb.replace(',', '.'));
    return Number.isFinite(val) && val > 0 ? Math.round(val * GIB) : 0;
  }, [sizeGb]);

  const calc = useMemo(
    () => calculateFat32Split(totalBytes, titleId, format, splitMode, clusterKb),
    [totalBytes, titleId, format, splitMode, clusterKb]
  );

  const localFileSplitLimit =
    splitMode === '2gib-safe' ? WBFS_SPLIT_2GIB_BYTES : WBFS_SPLIT_4GIB_BYTES;

  const localFileChunks = useMemo(() => {
    if (!selectedLocalFile) return [];
    const count = Math.max(1, Math.ceil(selectedLocalFile.size / localFileSplitLimit));
    const lowerName = selectedLocalFile.name.toLowerCase();
    const detectedFormat: GameFormat = lowerName.endsWith('.wua')
      ? 'wua'
      : lowerName.endsWith('.iso')
      ? 'iso'
      : 'wbfs';
    const stem = selectedLocalFile.name.replace(/\.[^.]+$/, '') || 'GAME';
    return Array.from({ length: count }, (_, idx) => {
      const start = idx * localFileSplitLimit;
      const end = Math.min(selectedLocalFile.size, start + localFileSplitLimit);
      return {
        index: idx,
        filename: `${stem}${getSplitExtension(detectedFormat, idx)}`,
        start,
        end,
        bytes: end - start,
      };
    });
  }, [selectedLocalFile, localFileSplitLimit]);

  const handleDownloadSlice = (chunk: (typeof localFileChunks)[number]) => {
    if (!selectedLocalFile) return;
    const blob = selectedLocalFile.slice(chunk.start, chunk.end);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = chunk.filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setSlicerMsg(`Segment « ${chunk.filename} » (${formatBytes(chunk.bytes)}) préparé au téléchargement.`);
  };

  const handleCopyCmd = async () => {
    if (!calc.recommendedCommand) return;
    try {
      await navigator.clipboard.writeText(calc.recommendedCommand);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopiedCmd(true);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedCmd(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      // ignore if clipboard blocked
    }
  };

  const completedPrereqs = Object.values(checkedPrereqs).filter(Boolean).length;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          Diagnostic FAT32 &amp; découpage 4 Gio
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Vérifiez l’architecture SD Aroma → USB FAT32, simulez vos segments alignés 32 Kio ou découpez directement un fichier local en segments inférieurs à{' '}
          <span className="font-mono font-medium text-slate-900 tabular-nums">
            {FAT32_MAX_FILE_BYTES.toLocaleString('fr-FR')} octets
          </span>.
        </p>
      </div>

      {/* SD Format Clarification */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-start gap-3">
          <HardDrive className="mt-0.5 h-5 w-5 shrink-0 text-[#007BA1]" aria-hidden="true" />
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Quel format pour la carte SD Wii U (Aroma) ?
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              La Wii U n’utilise son format chiffré propriétaire (<strong>WFS</strong>) que sur sa mémoire interne et sur un disque USB formaté par la console elle-même. La <strong>carte SD</strong> utilisée par la Wii U et <strong>Aroma</strong> doit obligatoirement être en <strong>FAT32 (MBR, clusters 32 Kio)</strong> : placez <span className="font-mono text-xs">fatloader_u.wuhb</span> dans <span className="font-mono text-xs">sd:/wiiu/apps/fatloader_u/</span>, puis branchez votre second périphérique externe FAT32 (<span className="font-mono text-xs">{config.usbMountPoint}</span>).
            </p>
          </div>
        </div>
      </section>

      {/* Real Browser File Slicer */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Découpeur réel de fichier local (&gt; 4 Gio)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Sélectionnez un fichier <span className="font-mono text-xs">.wbfs</span>, <span className="font-mono text-xs">.iso</span> ou <span className="font-mono text-xs">.wua</span> sur votre ordinateur : le découpage s’exécute localement sans envoi sur Internet.
            </p>
          </div>
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => slicerInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#007BA1] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#006687] whitespace-nowrap"
            >
              <Scissors className="h-4 w-4" aria-hidden="true" />
              Choisir un fichier à découper
            </button>
            <input
              ref={slicerInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setSelectedLocalFile(file);
                setSlicerMsg(null);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {selectedLocalFile && (
          <div className="mt-5 space-y-3 border-t border-slate-200 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-mono font-medium text-slate-900">{selectedLocalFile.name}</span>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {formatBytes(selectedLocalFile.size)} · {localFileChunks.length} segment(s)
              </span>
            </div>

            {selectedLocalFile.size <= FAT32_MAX_FILE_BYTES && (
              <p className="text-xs font-medium text-emerald-700">
                Ce fichier est déjà ≤ 4 Gio : il peut être copié directement sur un disque FAT32 sans découpage.
              </p>
            )}

            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {localFileChunks.map((chunk) => (
                <li key={chunk.filename} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                  <div>
                    <p className="font-mono text-xs font-medium text-slate-900">{chunk.filename}</p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatBytes(chunk.bytes)} · {chunk.bytes.toLocaleString('fr-FR')} o
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDownloadSlice(chunk)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Télécharger ce segment
                  </button>
                </li>
              ))}
            </ul>

            {slicerMsg && (
              <p className="text-xs font-medium text-[#007BA1]" role="status">
                {slicerMsg}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Calculator Panel */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Simulateur de découpage
            </h2>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="diag-size" className="mb-1.5 block text-sm font-medium text-slate-800">
                  Taille (Gio)
                </label>
                <input
                  id="diag-size"
                  type="number"
                  step="0.01"
                  min="0.1"
                  max="64"
                  value={sizeGb}
                  onChange={(e) => setSizeGb(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
                />
              </div>
              <div>
                <label htmlFor="diag-id" className="mb-1.5 block text-sm font-medium text-slate-800">
                  Title ID
                </label>
                <input
                  id="diag-id"
                  type="text"
                  value={titleId}
                  onChange={(e) => setTitleId(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Wii DVD (4,37 Gio)', val: '4.37', fmt: 'wbfs' as const },
                { label: 'Double couche (7,92 Gio)', val: '7.92', fmt: 'wbfs' as const },
                { label: 'WUA Wii U (6,80 Gio)', val: '6.80', fmt: 'wua' as const },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setSizeGb(preset.val);
                    setFormat(preset.fmt);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="diag-format" className="mb-1.5 block text-sm font-medium text-slate-800">
                  Format cible
                </label>
                <select
                  id="diag-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as GameFormat)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
                >
                  <option value="wbfs">WBFS (.wbfs/.wbf1)</option>
                  <option value="iso">ISO (.iso)</option>
                  <option value="wua">WUA (.wua)</option>
                </select>
              </div>
              <div>
                <label htmlFor="diag-cluster" className="mb-1.5 block text-sm font-medium text-slate-800">
                  Clusters FAT32
                </label>
                <select
                  id="diag-cluster"
                  value={clusterKb}
                  onChange={(e) => setClusterKb(Number(e.target.value) as 32 | 64)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
                >
                  <option value={32}>32 Kio (recommandé)</option>
                  <option value={64}>64 Kio (gros disques)</option>
                </select>
              </div>
            </div>

            <div>
              <span className="mb-1.5 block text-sm font-medium text-slate-800">Stratégie de découpage</span>
              <div className="inline-flex w-full rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setSplitMode('4gib-aligned')}
                  className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    splitMode === '4gib-aligned' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  4 Gio aligné 32 Kio
                </button>
                <button
                  type="button"
                  onClick={() => setSplitMode('2gib-safe')}
                  className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    splitMode === '2gib-safe' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  2 Gio compatibilité
                </button>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-6 lg:col-span-7 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Résultat du découpage
              </h2>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                {calc.needsSplit ? (
                  <>
                    <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    <span className="text-amber-700">{calc.chunkCount} segments requis</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    <span className="text-emerald-700">1 fichier compatible FAT32</span>
                  </>
                )}
              </span>
            </div>

            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Fichier généré</th>
                    <th className="px-4 py-2.5 text-right font-medium">Taille exacte</th>
                    <th className="px-4 py-2.5 text-right font-medium">Octets</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calc.chunks.map((chunk) => (
                    <tr key={chunk.filename} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-xs font-medium text-slate-900">
                        {chunk.filename}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {formatBytes(chunk.bytes)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-500 tabular-nums">
                        {chunk.bytes.toLocaleString('fr-FR')} o
                      </td>
                    </tr>
                  ))}
                  {calc.chunks.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-xs text-slate-500">
                        Entrez une taille valide pour calculer les segments.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {calc.recommendedCommand && (
              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-600">
                    Commande CLI recommandée ({format === 'wua' ? 'cdecrypt' : 'wit'})
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCmd}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#007BA1] hover:text-[#005B7A]"
                  >
                    {copiedCmd ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" /> Copié
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copier
                      </>
                    )}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg bg-[#0F172A] px-4 py-3 font-mono text-xs text-slate-100">
                  {calc.recommendedCommand}
                </pre>
              </div>
            )}

            <p className="mt-3 text-xs text-slate-500 tabular-nums">
              Perte de fin de cluster ({clusterKb} Kio) : {formatBytes(calc.wastedSlackBytes)} · Plafond par segment : {calc.splitLimitBytes.toLocaleString('fr-FR')} o.
            </p>
          </div>
        </div>
      </section>

      {/* Hardware Reality Checklist */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2">
            <Info className="h-5 w-5 text-[#007BA1]" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Prérequis matériels SD Aroma &amp; USB FAT32
            </h2>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {completedPrereqs}/{PREREQUISITES.length} vérifiés
          </span>
        </div>

        <ul className="divide-y divide-slate-100">
          {PREREQUISITES.map((item) => {
            const checked = Boolean(checkedPrereqs[item.id]);
            return (
              <li key={item.id} className="py-4">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setCheckedPrereqs((prev) => ({ ...prev, [item.id]: e.target.checked }))
                    }
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-[#007BA1] focus:ring-[#009AC7]"
                  />
                  <div>
                    <p className={`text-sm font-medium ${checked ? 'text-slate-900' : 'text-slate-800'}`}>
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-sm leading-relaxed text-slate-600">{item.detail}</p>
                  </div>
                </label>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
