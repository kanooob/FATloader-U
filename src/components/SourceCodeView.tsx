import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import type { HomebrewSourceFile } from '../types';

interface SourceCodeViewProps {
  files: HomebrewSourceFile[];
  version: string;
  environment: string;
  onExportZip: () => void;
}

export function SourceCodeView({ files, version, environment, onExportZip }: SourceCodeViewProps) {
  const [selectedPath, setSelectedPath] = useState<string>('src/main.cpp');
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const activeFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0],
    [files, selectedPath]
  );

  const lineCount = useMemo(() => activeFile.content.split('\n').length, [activeFile]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopied(true);
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      // Fallback: ignore silently if clipboard blocked in sandbox
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Code source homebrew Wii U
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Projet C++20 prêt pour devkitPPC et WUT ({environment}), généré dynamiquement selon votre configuration et versionné en SimVer <span className="font-mono font-medium text-slate-900">v{version}</span>.
          </p>
        </div>

        <button
          type="button"
          onClick={onExportZip}
          className="inline-flex w-fit items-center gap-2 rounded-lg bg-[#007BA1] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#006687] whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Télécharger le code source (.zip)
        </button>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-3.5 text-sm text-amber-950">
        <strong>Important :</strong> ce ZIP contient du <strong>code source C++</strong> à compiler en{' '}
        <span className="font-mono text-xs">{environment === 'Aroma' ? 'fatloader_u.wuhb' : 'fatloader_u.rpx'}</span>{' '}
        (via <strong>GitHub Actions</strong> grâce au fichier <span className="font-mono text-xs">.github/workflows/build-wuhb.yml</span> ou via Docker <span className="font-mono text-xs">./build.sh</span>). Copier les fichiers <span className="font-mono text-xs">.cpp</span> tels quels sur la carte SD ne fait apparaître aucune application dans Aroma.
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-col lg:flex-row">
          {/* File tree */}
          <nav
            aria-label="Arborescence du projet C++"
            className="border-b border-slate-200 bg-slate-50/70 p-3 lg:w-80 lg:shrink-0 lg:border-b-0 lg:border-r"
          >
            <p className="px-3 py-2 text-xs font-semibold text-slate-500">
              {files.length} fichiers générés
            </p>
            <ul className="max-h-[420px] space-y-0.5 overflow-y-auto lg:max-h-[620px]">
              {files.map((file) => {
                const isActive = file.path === activeFile.path;
                return (
                  <li key={file.path}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPath(file.path);
                        setCopied(false);
                      }}
                      title={file.path}
                      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                        isActive
                          ? 'bg-[#E6F5FA] font-semibold text-[#005B7A]'
                          : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
                      <span className="truncate font-mono">{file.path}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Code viewer */}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
              <div className="min-w-0">
                <p className="truncate font-mono text-sm font-semibold text-slate-900">
                  {activeFile.path}
                </p>
                <p className="text-xs text-slate-500">
                  {activeFile.description}
                  <span aria-hidden="true"> · </span>
                  <span className="tabular-nums">{lineCount} lignes</span>
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    Copié
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copier le fichier
                  </>
                )}
              </button>
            </div>

            <div className="max-h-[620px] overflow-auto bg-[#0F172A] p-5 text-[12.5px] leading-relaxed text-slate-100">
              <pre className="font-mono">
                <code>{activeFile.content}</code>
              </pre>
            </div>
          </div>
        </div>
      </div>

      {/* Build steps reminder */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Compiler le binaire {environment === 'Aroma' ? 'fatloader_u.wuhb' : 'fatloader_u.rpx'}
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          <strong>Option 1 (sans Docker) :</strong> importez le dossier extrait dans un dépôt GitHub ; le workflow <span className="font-mono text-xs">.github/workflows/build-wuhb.yml</span> compile automatiquement <span className="font-mono text-xs">{environment === 'Aroma' ? 'fatloader_u.wuhb' : 'fatloader_u.rpx'}</span> avec <span className="font-mono text-xs">devkitpro/devkitppc</span> et <span className="font-mono text-xs">libmocha</span>.
        </p>
        <p className="mt-2 text-sm text-slate-600">
          <strong>Option 2 (avec Docker) :</strong> extrayez l’archive ZIP sur votre ordinateur puis lancez :
        </p>
        <div className="mt-3 overflow-x-auto rounded-lg bg-[#0F172A] px-4 py-3 font-mono text-xs text-slate-100">
          unzip fatloader-u-v{version}.zip &amp;&amp; cd fatloader-u-v{version} &amp;&amp; chmod +x build.sh &amp;&amp; ./build.sh
        </div>
      </section>
    </div>
  );
}
