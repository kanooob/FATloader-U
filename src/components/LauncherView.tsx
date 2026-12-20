import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  Play,
  Plus,
  Search,
  Scissors,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { GameEntry, LoaderConfig, Platform } from '../types';
import { HERO_BANNER_IMAGE } from '../data/seedGames';
import {
  evaluateCompatibility,
  formatBytes,
  getCompatibilityLabel,
  parseDirectoryFilesToGames,
} from '../utils/fat32';
import { GameCover } from './GameCover';

interface LauncherViewProps {
  games: GameEntry[];
  config: LoaderConfig;
  selectedGameId: string | null;
  onSelectGame: (id: string) => void;
  onLaunchGame: (game: GameEntry) => void;
  onOpenAddModal: () => void;
  onDeleteGame: (id: string) => void;
  onImportGames: (games: GameEntry[]) => void;
  onOpenDiagnostics: (game: GameEntry) => void;
  onAutoSplitGame: (game: GameEntry) => void;
  onResetLibrary: () => void;
}

export function LauncherView({
  games,
  config,
  selectedGameId,
  onSelectGame,
  onLaunchGame,
  onOpenAddModal,
  onDeleteGame,
  onImportGames,
  onOpenDiagnostics,
  onAutoSplitGame,
  onResetLibrary,
}: LauncherViewProps) {
  const [filter, setFilter] = useState<'all' | Platform>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'title' | 'size' | 'compat'>('title');
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stats = useMemo(() => {
    const totalBytes = games.reduce((sum, g) => sum + g.totalBytes, 0);
    const wiiuCount = games.filter((g) => g.platform === 'wiiu').length;
    const wiiCount = games.filter((g) => g.platform === 'wii').length;
    const attentionCount = games.filter(
      (g) => evaluateCompatibility(g.platform, g.format, g.largestFileBytes, g.splitParts.length) !== 'compatible'
    ).length;
    return { totalBytes, wiiuCount, wiiCount, attentionCount };
  }, [games]);

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = games.filter((g) => {
      if (filter !== 'all' && g.platform !== filter) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.titleId.toLowerCase().includes(q) ||
        g.format.toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'size') return b.totalBytes - a.totalBytes;
      if (sortBy === 'compat') {
        const rank = { incompatible: 0, split_required: 1, compatible: 2 };
        const sa = evaluateCompatibility(a.platform, a.format, a.largestFileBytes, a.splitParts.length);
        const sb = evaluateCompatibility(b.platform, b.format, b.largestFileBytes, b.splitParts.length);
        return rank[sa] - rank[sb] || a.title.localeCompare(b.title);
      }
      return a.title.localeCompare(b.title);
    });
    return sorted;
  }, [games, filter, search, sortBy]);

  const selectedGame = useMemo(
    () => filteredGames.find((g) => g.id === selectedGameId) ?? filteredGames[0] ?? null,
    [filteredGames, selectedGameId]
  );

  const handleFolderSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const descriptors = Array.from(fileList).map((f) => ({
      relativePath: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
      size: f.size,
    }));
    const found = parseDirectoryFilesToGames(descriptors);
    if (found.length === 0) {
      setScanMessage(
        'Aucun jeu Wii (.wbfs/.iso) ni Wii U (Loadiine/.wua) détecté dans ce dossier.'
      );
      return;
    }
    onImportGames(found);
    setScanMessage(`${found.length} jeu(x) détecté(s) et ajouté(s) depuis votre dossier USB.`);
  };

  return (
    <div className="space-y-8">
      {/* Hero Banner with Wii U Hardware Studio Photography */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="grid items-stretch lg:grid-cols-12">
          <div className="flex flex-col justify-center p-6 sm:p-8 lg:col-span-7">
            <p className="text-xs font-medium text-[#007BA1]">
              SD {config.environment} (.wuhb · FAT32)
              <span aria-hidden="true"> · </span>
              USB externe {config.usbMountPoint}
              <span aria-hidden="true"> · </span>
              Split auto &gt; 4 Gio
            </p>
            <h1 className="font-display mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
              Application Aroma sur carte SD vers vos jeux en USB FAT32
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-600 sm:text-[15px]">
              Déployée en <span className="font-mono text-xs">.wuhb</span> sur la carte SD FAT32 de la Wii U, l’application accède à un second périphérique USB externe FAT32 via <span className="font-mono text-xs">libmocha</span> et découpe automatiquement tout fichier supérieur à 4 Gio.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="inline-flex items-center gap-2 rounded-lg bg-[#007BA1] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#006687] whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Ajouter un jeu
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <FolderOpen className="h-4 w-4" aria-hidden="true" />
                Scanner un dossier USB
              </button>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                multiple
                webkitdirectory=""
                onChange={(e) => handleFolderSelected(e.target.files)}
              />
            </div>
            {scanMessage && (
              <p className="mt-3 text-xs font-medium text-[#007BA1]" role="status">
                {scanMessage}
              </p>
            )}
          </div>

          <div className="relative min-h-[200px] bg-slate-100 lg:col-span-5">
            <img
              src={HERO_BANNER_IMAGE}
              alt="Console Wii U blanche et son GamePad posés sur un socle en pierre grise"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
        </div>

        {/* Full-width 4-column summary strip directly below hero split */}
        <div className="grid grid-cols-2 gap-px border-t border-slate-200 bg-slate-200 sm:grid-cols-4">
          <div className="bg-slate-50/90 px-5 py-4 sm:px-6">
            <p className="text-xs text-slate-500">Catalogue</p>
            <p className="mt-1 font-display text-xl font-bold text-slate-900 tabular-nums">
              {games.length} titres
            </p>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              {stats.wiiuCount} Wii U · {stats.wiiCount} Wii
            </p>
          </div>
          <div className="bg-slate-50/90 px-5 py-4 sm:px-6">
            <p className="text-xs text-slate-500">Volume indexé</p>
            <p className="mt-1 font-display text-xl font-bold text-slate-900 tabular-nums">
              {formatBytes(stats.totalBytes)}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">Clusters {config.clusterSizeKb} Kio</p>
          </div>
          <div className="bg-slate-50/90 px-5 py-4 sm:px-6">
            <p className="text-xs text-slate-500">Limite FAT32</p>
            <p className="mt-1 font-display text-xl font-bold text-slate-900 tabular-nums">
              4,00 Gio
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
              <span className="hidden sm:inline">4 294 967 295 o max</span>
              <span className="sm:hidden">4 Gio − 1 o max</span>
            </p>
          </div>
          <div className="bg-slate-50/90 px-5 py-4 sm:px-6">
            <p className="text-xs text-slate-500">À préparer</p>
            <p className="mt-1 font-display text-xl font-bold text-slate-900 tabular-nums">
              {stats.attentionCount}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {stats.attentionCount > 0 ? 'Découpage / extraction' : 'Tous prêts FAT32'}
            </p>
          </div>
        </div>
      </section>

      {/* Toolbar: Segmented filter + Search + Sort */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="inline-flex w-fit items-center gap-1 rounded-lg bg-slate-200/70 p-1"
          role="tablist"
          aria-label="Filtrer par plateforme"
        >
          {(
            [
              { id: 'all', label: 'Tous' },
              { id: 'wiiu', label: 'Wii U' },
              { id: 'wii', label: 'Wii' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <div className="relative w-full sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un titre ou Title ID…"
              aria-label="Rechercher un titre ou Title ID"
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
            />
          </div>

          <select
            aria-label="Trier les jeux"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'title' | 'size' | 'compat')}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-[#007BA1] focus:outline-none focus:ring-2 focus:ring-[#009AC7]/20"
          >
            <option value="title">Trier : Titre</option>
            <option value="size">Trier : Taille</option>
            <option value="compat">Trier : Compatibilité</option>
          </select>
        </div>
      </div>

      {/* Library Grid + Selected Game Inspector */}
      {filteredGames.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center">
          <HardDrive className="h-8 w-8 text-slate-400" aria-hidden="true" />
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
            Aucun jeu ne correspond à votre recherche
          </h2>
          <p className="mt-1 max-w-md text-sm text-slate-500">
            Modifiez le filtre, ajoutez manuellement une entrée FAT32 ou réinitialisez le catalogue d’exemple.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setFilter('all');
                setSearch('');
              }}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Effacer les filtres
            </button>
            <button
              type="button"
              onClick={onResetLibrary}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Restaurer les démos
            </button>
          </div>
        </div>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-12">
          {/* Cards grid */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:col-span-8">
            {filteredGames.map((game) => {
              const status = evaluateCompatibility(
                game.platform,
                game.format,
                game.largestFileBytes,
                game.splitParts.length
              );
              const isSelected = selectedGame?.id === game.id;

              return (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => onSelectGame(game.id)}
                  className={`group flex flex-col overflow-hidden rounded-xl border bg-white text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#009AC7] ${
                    isSelected
                      ? 'border-[#009AC7] ring-1 ring-[#009AC7]/30'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <GameCover game={game} className="aspect-[4/3] w-full" />
                  <div className="flex flex-1 flex-col p-4">
                    <div className="text-xs text-slate-500">
                      <span>{game.platform === 'wiiu' ? 'Wii U' : 'Wii'}</span>{' '}
                      <span aria-hidden="true">·</span>{' '}
                      <span className="font-mono uppercase">{game.format}</span>{' '}
                      <span aria-hidden="true">·</span>{' '}
                      <span className="font-mono tabular-nums">{formatBytes(game.totalBytes)}</span>
                    </div>
                    <h3 className="mt-1.5 line-clamp-1 font-display text-[15px] font-semibold text-slate-900">
                      {game.title}
                    </h3>
                    <div className="mt-auto flex items-center gap-1.5 pt-3 text-xs font-medium">
                      {status === 'compatible' ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                          <span className="text-emerald-700">{getCompatibilityLabel(status)}</span>
                        </>
                      ) : status === 'split_required' ? (
                        <>
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                          <span className="text-amber-700">{getCompatibilityLabel(status)}</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
                          <span className="text-red-700">{getCompatibilityLabel(status)}</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right detail panel */}
          {selectedGame && (
            <aside
              aria-label="Détails du jeu sélectionné"
              className="rounded-xl border border-slate-200 bg-white xl:sticky xl:top-20 xl:col-span-4"
            >
              <div className="overflow-hidden rounded-t-xl border-b border-slate-200">
                <GameCover game={selectedGame} className="aspect-[16/10] w-full" />
              </div>

              <div className="p-5">
                <div className="text-xs text-slate-500">
                  <span>{selectedGame.platform === 'wiiu' ? 'Wii U' : 'Wii (vWii)'}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono tabular-nums">{selectedGame.titleId}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{selectedGame.region}</span>
                </div>
                <h2 className="mt-1 font-display text-xl font-bold text-slate-900">
                  {selectedGame.title}
                </h2>
                {selectedGame.notes && (
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{selectedGame.notes}</p>
                )}

                <dl className="mt-5 divide-y divide-slate-100 border-t border-slate-100 text-sm">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500">Taille totale</dt>
                    <dd className="font-mono text-xs font-medium text-slate-900 tabular-nums">
                      {formatBytes(selectedGame.totalBytes)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500">Plus gros fichier</dt>
                    <dd className="font-mono text-xs font-medium text-slate-900 tabular-nums">
                      {formatBytes(selectedGame.largestFileBytes)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500">Format USB</dt>
                    <dd className="font-mono text-xs font-medium uppercase text-slate-900">
                      {selectedGame.format}
                    </dd>
                  </div>
                  <div className="py-2.5">
                    <dt className="text-slate-500">Chemin attendu</dt>
                    <dd className="mt-1 break-all rounded-md bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-700">
                      {selectedGame.usbPath}
                    </dd>
                  </div>
                  {selectedGame.splitParts.length > 0 && (
                    <div className="py-2.5">
                      <dt className="text-slate-500">Fichiers détectés</dt>
                      <dd className="mt-1 font-mono text-xs text-slate-700">
                        {selectedGame.splitParts.join(' · ')}
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="mt-5 flex flex-col gap-2.5">
                  {evaluateCompatibility(
                    selectedGame.platform,
                    selectedGame.format,
                    selectedGame.largestFileBytes,
                    selectedGame.splitParts.length
                  ) === 'split_required' && (
                    <button
                      type="button"
                      onClick={() => onAutoSplitGame(selectedGame)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#007BA1] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#006687] whitespace-nowrap"
                    >
                      <Scissors className="h-4 w-4" aria-hidden="true" />
                      Découper automatiquement (4 Gio)
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onLaunchGame(selectedGame)}
                    className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      evaluateCompatibility(
                        selectedGame.platform,
                        selectedGame.format,
                        selectedGame.largestFileBytes,
                        selectedGame.splitParts.length
                      ) === 'split_required'
                        ? 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                        : 'bg-[#007BA1] text-white hover:bg-[#006687]'
                    }`}
                  >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    Lancer sur {selectedGame.platform === 'wiiu' ? 'Wii U' : 'vWii'}
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenDiagnostics(selectedGame)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                    >
                      <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                      Simulateur split
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteGame(selectedGame.id)}
                      aria-label={`Supprimer ${selectedGame.title}`}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Supprimer
                    </button>
                  </div>
                </div>
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
