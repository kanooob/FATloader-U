import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Monitor, RotateCcw, Terminal, X } from 'lucide-react';
import type { GameEntry, LoaderConfig } from '../types';
import { evaluateCompatibility, formatBytes } from '../utils/fat32';

interface LaunchModalProps {
  game: GameEntry | null;
  config: LoaderConfig;
  onClose: () => void;
  onOpenDiagnostics: (game: GameEntry) => void;
  onAutoSplitGame: (game: GameEntry) => GameEntry;
}

interface BootStep {
  code: string;
  label: string;
  detail: string;
}

export function LaunchModal({
  game,
  config,
  onClose,
  onOpenDiagnostics,
  onAutoSplitGame,
}: LaunchModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [running, setRunning] = useState(true);

  const status = game
    ? evaluateCompatibility(game.platform, game.format, game.largestFileBytes, game.splitParts.length)
    : 'compatible';

  const steps: BootStep[] = game
    ? game.platform === 'wii'
      ? [
          {
            code: '01',
            label: `Exécution depuis la carte SD (${config.environment})`,
            detail: `fatloader_u.${config.environment === 'Aroma' ? 'wuhb' : 'rpx'} chargé sur ${config.sdMountPoint} (FAT32 MBR)`,
          },
          {
            code: '02',
            label: `Montage USB FAT32 externe via libmocha`,
            detail: `Ouverture de ${config.usbMountPoint} · lecture de ${game.usbPath}`,
          },
          {
            code: '03',
            label: `Contrôle des segments WBFS (≤ 4 Gio)`,
            detail:
              game.splitParts.length > 0
                ? `${game.splitParts.length} segment(s) prêt(s) : ${game.splitParts.join(', ')}`
                : `Taille totale ${formatBytes(game.totalBytes)}`,
          },
          {
            code: '04',
            label: `Bascule vWii vers forwarder ${config.vwiiForwarderId}`,
            detail: `Appel _SYSLaunchTitleWithStdArgsInNoSplash() · ${config.vwiiLoaderName} · cIOS d2x v11`,
          },
        ]
      : [
          {
            code: '01',
            label: `Exécution depuis la carte SD (${config.environment})`,
            detail: `fatloader_u.${config.environment === 'Aroma' ? 'wuhb' : 'rpx'} chargé sur ${config.sdMountPoint} (FAT32 MBR)`,
          },
          {
            code: '02',
            label: `Montage du second périphérique USB FAT32`,
            detail: `${config.usbMountPoint} via ${config.fat32PatchMode} · fichier max ${formatBytes(game.largestFileBytes)}`,
          },
          {
            code: '03',
            label:
              game.format === 'wua'
                ? `Vérification de l’archive WUA`
                : `Redirection FS vers ${game.usbPath}`,
            detail:
              game.format === 'wua'
                ? `Segments disponibles : ${game.splitParts.join(', ')} (ou extraction Loadiine via cdecrypt)`
                : `Redirection virtuelle /vol/code et /vol/content vers le disque externe`,
          },
          {
            code: '04',
            label: `Lancement de la session GamePad / TV`,
            detail: `Miroir GamePad ${config.gamepadMirror ? 'activé' : 'désactivé'} · résolution ${config.videoMode}`,
          },
        ]
    : [];

  useEffect(() => {
    if (!game) return;
    setStepIndex(0);
    setRunning(status === 'compatible');
  }, [game, status]);

  useEffect(() => {
    if (!game || !running || status !== 'compatible') return;
    if (stepIndex >= steps.length) {
      setRunning(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStepIndex((prev) => prev + 1);
    }, 520);
    return () => window.clearTimeout(timer);
  }, [game, running, status, stepIndex, steps.length]);

  useEffect(() => {
    if (!game) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, onClose]);

  if (!game) return null;

  const isComplete = status === 'compatible' && stepIndex >= steps.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="launch-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h2 id="launch-modal-title" className="font-display truncate text-lg font-bold text-slate-900">
              Aperçu du lancement — {game.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              SD {config.environment} → USB FAT32 ({config.usbMountPoint})
              <span aria-hidden="true"> · </span>
              <span className="font-mono tabular-nums">{game.titleId}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer l’aperçu de lancement"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6">
          {/* Simulated Wii U TV / GamePad screen */}
          <div className="rounded-xl border border-slate-800 bg-[#0F172A] p-5 text-slate-100">
            <div className="mb-4 flex items-center justify-between border-b border-slate-700/80 pb-3 text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <Monitor className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                <span className="font-medium">
                  {config.gamepadMirror ? 'Sortie TV + GamePad (miroir)' : 'Sortie TV uniquement'}
                </span>
              </div>
              <span className="font-mono text-slate-400 tabular-nums">
                {game.platform === 'wiiu' ? config.environment : `vWii · ${config.vwiiForwarderId}`}
              </span>
            </div>

            {status !== 'compatible' ? (
              <div className="flex items-start gap-3 py-4">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-white">
                    Fichier supérieur à 4 Gio détecté sur FAT32
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">
                    Le fichier principal pèse{' '}
                    <span className="font-mono tabular-nums text-white">
                      {formatBytes(game.largestFileBytes)}
                    </span>
                    , au-delà de la limite physique FAT32 (4 294 967 295 octets). Lancez le découpage automatique aligné 32 Kio pour poursuivre.
                  </p>
                </div>
              </div>
            ) : (
              <ol className="space-y-3">
                {steps.map((step, i) => {
                  const done = i < stepIndex;
                  const active = i === stepIndex && running;
                  return (
                    <li
                      key={step.code}
                      className={`flex items-start gap-3 transition-opacity duration-200 ${
                        done || active ? 'opacity-100' : 'opacity-35'
                      }`}
                    >
                      <span className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                        {done ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                        ) : (
                          step.code
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white">{step.label}</p>
                        <p className="mt-0.5 break-words font-mono text-xs text-slate-400">
                          {step.detail}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            {isComplete && (
              <div className="mt-5 flex items-center gap-2 border-t border-slate-700/80 pt-4 text-sm text-emerald-300">
                <Terminal className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Séquence simulée terminée. Pour exécuter ce lancement sur console réelle, compilez le projet C++ (.wuhb).
                </span>
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
            {status === 'split_required' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onAutoSplitGame(game);
                  }}
                  className="rounded-lg bg-[#007BA1] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#006687] whitespace-nowrap shrink-0"
                >
                  Découper automatiquement et relancer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const current = game;
                    onClose();
                    onOpenDiagnostics(current);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Ouvrir le découpeur réel
                </button>
              </>
            ) : status !== 'compatible' ? (
              <button
                type="button"
                onClick={() => {
                  const current = game;
                  onClose();
                  onOpenDiagnostics(current);
                }}
                className="rounded-lg bg-[#007BA1] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#006687] whitespace-nowrap shrink-0"
              >
                Ouvrir le diagnostic 4 Gio
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setStepIndex(0);
                  setRunning(true);
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Relancer la séquence
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Fermer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
