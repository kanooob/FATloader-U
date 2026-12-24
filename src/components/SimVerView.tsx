import { useEffect, useRef, useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import type { SimVerCriterion } from '../types';
import type { SimVerEvaluation } from '../utils/simver';

interface SimVerViewProps {
  criteria: SimVerCriterion[];
  evaluation: SimVerEvaluation;
  onToggleCriterion: (id: string) => void;
  onResetCriteria: () => void;
}

const CATEGORY_LABELS: Record<SimVerCriterion['category'], string> = {
  core: 'Noyau WUT',
  fat32: 'Stockage FAT32',
  vwii: 'Bascule vWii',
  packaging: 'Packaging & Tests',
  hardware: 'Validation matérielle',
};

export function SimVerView({
  criteria,
  evaluation,
  onToggleCriterion,
  onResetCriteria,
}: SimVerViewProps) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyChangelog = async () => {
    try {
      await navigator.clipboard.writeText(evaluation.changelogMarkdown);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopied(true);
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Versioning SimVer &amp; auto-évaluation
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Le numéro <span className="font-mono text-xs">MAJOR.MINOR.PATCH</span> est recalculé de façon transparente à partir de critères d’ingénierie vérifiables. La version <span className="font-mono text-xs">1.0.0</span> reste bloquée tant que la compilation devkitPPC et le test sur console Wii U physique ne sont pas validés.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetCriteria}
          className="inline-flex w-fit items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Réinitialiser l’audit
        </button>
      </div>

      {/* Evaluated Version Summary */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="grid items-center gap-6 md:grid-cols-12">
          <div className="md:col-span-5">
            <p className="text-xs font-medium text-slate-500">
              Version auto-évaluée
              <span aria-hidden="true"> · </span>
              {evaluation.stageLabel}
            </p>
            <p className="mt-1 font-display text-5xl font-bold tracking-tight text-slate-900 tabular-nums">
              v{evaluation.version}
            </p>
            <p className="mt-2 text-xs text-slate-500 tabular-nums">
              {evaluation.passedCount}/{evaluation.totalCount} critères validés ({evaluation.readinessPercent} %)
            </p>
          </div>
          <div className="border-t border-slate-200 pt-4 md:col-span-7 md:border-l md:border-t-0 md:pl-6 md:pt-0">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Justification de la version
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {evaluation.rationale}
            </p>
          </div>
        </div>
      </section>

      {/* Interactive Rubric */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Grille de critères SimVer
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Cochez les validations terrain (ex. après exécution de <span className="font-mono">./build.sh</span> ou test sur votre console) pour recalculer immédiatement la version exportée.
          </p>
        </div>

        <ul className="divide-y divide-slate-100">
          {criteria.map((item) => (
            <li key={item.id} className="px-6 py-4 transition-colors hover:bg-slate-50/70">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={item.passed}
                  onChange={() => onToggleCriterion(item.id)}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-[#007BA1] focus:ring-[#009AC7]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900">{item.label}</span>
                    <span className="text-xs text-slate-500">
                      {CATEGORY_LABELS[item.category]}
                      <span aria-hidden="true"> · </span>
                      {item.weight === 'major_gate'
                        ? 'Requis pour 1.0'
                        : item.weight === 'minor'
                        ? 'Mineur'
                        : 'Correctif'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{item.detail}</p>
                </div>
              </label>
            </li>
          ))}
        </ul>
      </section>

      {/* Generated CHANGELOG */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-3.5">
          <h2 className="font-mono text-sm font-semibold text-slate-900">CHANGELOG.md</h2>
          <button
            type="button"
            onClick={handleCopyChangelog}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> Copié
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copier Markdown
              </>
            )}
          </button>
        </div>
        <pre className="overflow-x-auto bg-[#0F172A] p-5 font-mono text-xs leading-relaxed text-slate-100">
          {evaluation.changelogMarkdown}
        </pre>
      </section>
    </div>
  );
}
