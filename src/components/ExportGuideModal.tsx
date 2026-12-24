import { useEffect } from 'react';
import { AlertCircle, CheckCircle2, FolderOutput, X } from 'lucide-react';

interface ExportGuideModalProps {
  open: boolean;
  version: string;
  environment: 'Aroma' | 'Tiramisu';
  onClose: () => void;
  onViewSource: () => void;
}

export function ExportGuideModal({
  open,
  version,
  environment,
  onClose,
  onViewSource,
}: ExportGuideModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const artifact = environment === 'Aroma' ? 'fatloader_u.wuhb' : 'fatloader_u.rpx';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-guide-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
            <h2 id="export-guide-title" className="font-display text-lg font-bold text-slate-900">
              Code source téléchargé (v{version})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les instructions"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6 text-sm text-slate-700">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-amber-950">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <p className="leading-relaxed">
              <strong>Ne copiez pas le dossier ZIP extrait directement sur la carte SD :</strong> il contient le <strong>code source C++</strong> (pas encore le binaire <span className="font-mono text-xs">{artifact}</span>). Aroma n’affiche aucune application tant que le projet n’est pas compilé.
            </p>
          </div>

          <div className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Option 1 — Compiler sans rien installer (GitHub Actions)
            </h3>
            <ol className="list-decimal space-y-1.5 pl-5 text-slate-600">
              <li>Créez un dépôt vide sur GitHub et importez le contenu extrait du ZIP (y compris <span className="font-mono text-xs">.github/workflows/build-wuhb.yml</span>).</li>
              <li>Ouvrez l’onglet <strong>Actions</strong> sur GitHub : la compilation <span className="font-mono text-xs">devkitpro/devkitppc</span> démarre automatiquement.</li>
              <li>Téléchargez l’artefact généré contenant le vrai fichier <span className="font-mono text-xs">{artifact}</span>.</li>
            </ol>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Option 2 — Compiler sur votre PC (Docker)
            </h3>
            <pre className="overflow-x-auto rounded-lg bg-[#0F172A] px-4 py-2.5 font-mono text-xs text-slate-100">
              cd fatloader-u-v{version} &amp;&amp; chmod +x build.sh &amp;&amp; ./build.sh
            </pre>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
            <FolderOutput className="mt-0.5 h-4 w-4 shrink-0 text-[#007BA1]" aria-hidden="true" />
            <div>
              <p className="font-semibold text-slate-900">Emplacement final sur la carte SD FAT32 :</p>
              <p className="mt-0.5 font-mono text-slate-600">
                sd:/wiiu/apps/fatloader_u/{artifact}
              </p>
              <p className="font-mono text-slate-500">
                sd:/wiiu/apps/fatloader_u/config.ini
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onViewSource();
              }}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              Voir le workflow GitHub
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[#007BA1] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#006687] whitespace-nowrap"
            >
              Compris
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
