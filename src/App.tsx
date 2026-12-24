/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Code2,
  Download,
  GitBranch,
  HardDrive,
  Menu,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { GameEntry, LoaderConfig, NavSection, SimVerCriterion } from './types';
import { DEFAULT_CONFIG, SEED_GAMES } from './data/seedGames';
import { DEFAULT_SIMVER_CRITERIA, evaluateSimVer } from './utils/simver';
import { applyAutoSplitToGame } from './utils/fat32';
import { generateHomebrewProject } from './utils/homebrewGenerator';
import { triggerZipDownload } from './utils/zipBuilder';
import { LauncherView } from './components/LauncherView';
import { SourceCodeView } from './components/SourceCodeView';
import { DiagnosticsView } from './components/DiagnosticsView';
import { ConfigView } from './components/ConfigView';
import { SimVerView } from './components/SimVerView';
import { LaunchModal } from './components/LaunchModal';
import { AddGameModal } from './components/AddGameModal';
import { ExportGuideModal } from './components/ExportGuideModal';

const STORAGE_GAMES_KEY = 'fatloader_u_games_v1';
const STORAGE_CONFIG_KEY = 'fatloader_u_config_v2';
const STORAGE_SIMVER_KEY = 'fatloader_u_simver_v4';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof HardDrive }> = [
  { id: 'launcher', label: 'Bibliothèque', icon: HardDrive },
  { id: 'source', label: 'Code source C++', icon: Code2 },
  { id: 'diagnostics', label: 'Diagnostic FAT32', icon: ShieldCheck },
  { id: 'config', label: 'Configuration', icon: Settings },
  { id: 'simver', label: 'Versioning SimVer', icon: GitBranch },
];

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mergeSimVerCriteria(stored: SimVerCriterion[]): SimVerCriterion[] {
  const byId = new Map<string, boolean>();
  for (const item of stored) {
    if (item && typeof item.id === 'string') {
      byId.set(item.id, Boolean(item.passed));
    }
  }
  return DEFAULT_SIMVER_CRITERIA.map((criterion) => ({
    ...criterion,
    // Keep auto-evaluated engineering checks fresh while preserving user hardware gate toggles
    passed: criterion.autoEvaluated ? criterion.passed : (byId.get(criterion.id) ?? criterion.passed),
  }));
}

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('launcher');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [games, setGames] = useState<GameEntry[]>(() => loadFromStorage(STORAGE_GAMES_KEY, SEED_GAMES));
  const [config, setConfig] = useState<LoaderConfig>(() => ({
    ...DEFAULT_CONFIG,
    ...loadFromStorage<Partial<LoaderConfig>>(STORAGE_CONFIG_KEY, DEFAULT_CONFIG),
  }));
  const [simverCriteria, setSimverCriteria] = useState<SimVerCriterion[]>(() =>
    mergeSimVerCriteria(loadFromStorage<SimVerCriterion[]>(STORAGE_SIMVER_KEY, DEFAULT_SIMVER_CRITERIA))
  );
  const toastTimerRef = useRef<number | null>(null);

  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [launchingGame, setLaunchingGame] = useState<GameEntry | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [exportGuideOpen, setExportGuideOpen] = useState(false);
  const [diagnosticsPrefill, setDiagnosticsPrefill] = useState<GameEntry | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeNav]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_GAMES_KEY, JSON.stringify(games));
    } catch {
      // ignore storage quota errors
    }
  }, [games]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // ignore
    }
  }, [config]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SIMVER_KEY, JSON.stringify(simverCriteria));
    } catch {
      // ignore
    }
  }, [simverCriteria]);

  const simverEvaluation = useMemo(() => evaluateSimVer(simverCriteria), [simverCriteria]);
  const homebrewFiles = useMemo(
    () => generateHomebrewProject(config, simverEvaluation),
    [config, simverEvaluation]
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = (message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
      toastTimerRef.current = null;
    }, 3000);
  };

  const handleExportZip = () => {
    const folder = `fatloader-u-v${simverEvaluation.version}`;
    triggerZipDownload(
      `${folder}.zip`,
      homebrewFiles.map((f) => ({ path: `${folder}/${f.path}`, content: f.content }))
    );
    setExportGuideOpen(true);
    showToast(`Code source ${folder}.zip téléchargé (${homebrewFiles.length} fichiers).`);
  };

  const handleAddGame = (game: GameEntry) => {
    setGames((prev) => [game, ...prev]);
    setSelectedGameId(game.id);
    showToast(`« ${game.title} » ajouté à votre bibliothèque FAT32.`);
  };

  const handleDeleteGame = (id: string) => {
    const target = games.find((g) => g.id === id);
    setGames((prev) => prev.filter((g) => g.id !== id));
    if (selectedGameId === id) {
      setSelectedGameId(null);
    }
    if (target) {
      showToast(`« ${target.title} » retiré de la liste.`);
    }
  };

  const handleImportGames = (imported: GameEntry[]): number => {
    const existingByKey = new Map(games.map((g) => [`${g.platform}-${g.titleId}`, g.id]));
    const uniqueNew: GameEntry[] = [];
    for (const g of imported) {
      const key = `${g.platform}-${g.titleId}`;
      if (!existingByKey.has(key)) {
        existingByKey.set(key, g.id);
        uniqueNew.push(g);
      }
    }
    if (uniqueNew.length > 0) {
      setGames((prev) => [...uniqueNew, ...prev]);
      setSelectedGameId(uniqueNew[0].id);
      showToast(`${uniqueNew.length} nouveau(x) jeu(x) ajouté(s) depuis votre dossier USB.`);
    } else if (imported[0]) {
      const matchId = existingByKey.get(`${imported[0].platform}-${imported[0].titleId}`);
      if (matchId) setSelectedGameId(matchId);
      showToast('Ces titres figurent déjà dans votre bibliothèque FAT32.');
    }
    return uniqueNew.length;
  };

  const handleOpenDiagnostics = (game: GameEntry) => {
    setDiagnosticsPrefill(game);
    setActiveNav('diagnostics');
  };

  const handleAutoSplitGame = (game: GameEntry): GameEntry => {
    const updated = applyAutoSplitToGame(game, config.splitSizeMode, config.clusterSizeKb);
    if (updated === game) {
      showToast(`« ${game.title} » ne nécessite aucun découpage FAT32.`);
      return game;
    }
    setGames((prev) => prev.map((g) => (g.id === game.id ? updated : g)));
    if (launchingGame?.id === game.id) {
      setLaunchingGame(updated);
    }
    showToast(
      `« ${updated.title} » découpé en ${updated.splitParts.length} segments FAT32 (${updated.splitParts.join(', ')}).`
    );
    return updated;
  };

  const handleToggleCriterion = (id: string) => {
    setSimverCriteria((prev) =>
      prev.map((c) => (c.id === id ? { ...c, passed: !c.passed } : c))
    );
  };

  const activeNavMeta = NAV_ITEMS.find((item) => item.id === activeNav) ?? NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen bg-[#F4F6F9] text-[#0F172A]">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-6">
          <button
            type="button"
            onClick={() => {
              setActiveNav('launcher');
              setMobileMenuOpen(false);
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            FATLoader <span className="text-[#007BA1]">U</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Fermer le menu"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Navigation principale" className="flex-1 space-y-1 p-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveNav(item.id);
                  setMobileMenuOpen(false);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#E6F5FA] text-[#005B7A]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-5 text-xs text-slate-500">
          <p className="font-medium text-slate-700">SD {config.environment} → USB FAT32</p>
          <p className="mt-1 tabular-nums">
            SimVer v{simverEvaluation.version}
            <span aria-hidden="true"> · </span>
            {simverEvaluation.stageLabel}
          </p>
          <p className="mt-0.5">
            {config.autoSplitOnOver4Gb ? 'Split auto > 4 Gio' : 'Split manuel'}
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar (≤ 64px height to respect 15% mobile sticky cap) */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir le menu de navigation"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm text-slate-500">
              <span className="hidden sm:inline">FATLoader U</span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">/</span>
              <span className="truncate font-semibold text-slate-900">{activeNavMeta.label}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportZip}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0 sm:text-sm"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Exporter le code (ZIP)</span>
            <span className="sm:hidden">Code ZIP</span>
          </button>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {activeNav === 'launcher' && (
            <LauncherView
              games={games}
              config={config}
              selectedGameId={selectedGameId}
              onSelectGame={setSelectedGameId}
              onLaunchGame={setLaunchingGame}
              onOpenAddModal={() => setAddModalOpen(true)}
              onDeleteGame={handleDeleteGame}
              onImportGames={handleImportGames}
              onOpenDiagnostics={handleOpenDiagnostics}
              onAutoSplitGame={handleAutoSplitGame}
              onResetLibrary={() => {
                setGames(SEED_GAMES);
                setSelectedGameId(null);
                showToast('Bibliothèque d’exemple restaurée.');
              }}
            />
          )}

          {activeNav === 'source' && (
            <SourceCodeView
              files={homebrewFiles}
              version={simverEvaluation.version}
              environment={config.environment}
              onExportZip={handleExportZip}
            />
          )}

          {activeNav === 'diagnostics' && (
            <DiagnosticsView
              config={config}
              prefillGame={diagnosticsPrefill}
              onClearPrefill={() => setDiagnosticsPrefill(null)}
            />
          )}

          {activeNav === 'config' && (
            <ConfigView
              config={config}
              onChange={setConfig}
              onReset={() => {
                setConfig(DEFAULT_CONFIG);
                showToast('Configuration réinitialisée par défaut.');
              }}
            />
          )}

          {activeNav === 'simver' && (
            <SimVerView
              criteria={simverCriteria}
              evaluation={simverEvaluation}
              onToggleCriterion={handleToggleCriterion}
              onResetCriteria={() => {
                setSimverCriteria(DEFAULT_SIMVER_CRITERIA);
                showToast('Grille d’auto-évaluation SimVer réinitialisée.');
              }}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <LaunchModal
        game={launchingGame}
        config={config}
        onClose={() => setLaunchingGame(null)}
        onOpenDiagnostics={handleOpenDiagnostics}
        onAutoSplitGame={handleAutoSplitGame}
      />

      <AddGameModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onAdd={handleAddGame}
      />

      <ExportGuideModal
        open={exportGuideOpen}
        version={simverEvaluation.version}
        environment={config.environment}
        onClose={() => setExportGuideOpen(false)}
        onViewSource={() => setActiveNav('source')}
      />

      {/* Lightweight Action Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
