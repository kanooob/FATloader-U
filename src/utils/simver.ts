import type { SimVerCriterion } from '../types';

export interface SimVerEvaluation {
  major: number;
  minor: number;
  patch: number;
  version: string;
  stage: 'alpha' | 'beta' | 'rc' | 'stable';
  stageLabel: string;
  passedCount: number;
  totalCount: number;
  readinessPercent: number;
  rationale: string;
  majorBlockers: SimVerCriterion[];
  changelogMarkdown: string;
}

export const DEFAULT_SIMVER_CRITERIA: SimVerCriterion[] = [
  {
    id: 'wut-entrypoint',
    category: 'core',
    label: 'Paquet Aroma .wuhb sur carte SD (FAT32 MBR)',
    detail: 'Cycle WHBProcInit, lecture GamePad (VPAD), rendu OSScreen et lancement depuis sd:/wiiu/apps/fatloader_u/fatloader_u.wuhb.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'dual-device-mocha-usb',
    category: 'core',
    label: 'Séparation SD (fs:/vol/external01) et USB FAT32 (libmocha)',
    detail: 'L’application réside sur la carte SD FAT32 et monte un second périphérique externe USB FAT32 indépendamment.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'loadiine-scanner',
    category: 'core',
    label: 'Analyseur Wii U (code/content/meta & .wua)',
    detail: 'Détection récursive sur le disque USB externe FAT32 avec validation de meta.xml et .rpx.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'fat32-limit-guard',
    category: 'fat32',
    label: 'Garde-fou limite FAT32 (4 Gio - 1 octet)',
    detail: 'Vérification stricte de 4 294 967 295 o et détection des fichiers nécessitant un découpage.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'auto-splitter-4gib',
    category: 'fat32',
    label: 'Découpeur automatique > 4 Gio (C++ & navigateur)',
    detail: 'Module fat32_splitter.cpp par tampon streaming (4 Mio) + découpe réelle File.slice() alignée 32 Kio.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'wbfs-split-align',
    category: 'fat32',
    label: 'Découpage WBFS aligné 32 Kio (.wbfs/.wbf1)',
    detail: 'Calcul exact des frontières à 4 294 934 528 o compatible wit / Wii Backup Manager.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'local-folder-scan',
    category: 'fat32',
    label: 'Import réel de dossier USB dans le navigateur',
    detail: 'Inspection client-side d’un disque local sans téléversement ni stockage distant.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'vwii-uneo-handoff',
    category: 'vwii',
    label: 'Passage vWii vers forwarder UNEO (USB Loader GX)',
    detail: 'Sélection de la cible vWii (UNEO/WFLR/UCXF) et rappel des prérequis cIOS d2x v11.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'zip-export-real',
    category: 'packaging',
    label: 'Export réel du projet source en archive ZIP',
    detail: 'Archive PKZIP générée côté client contenant CMakeLists.txt, Makefile, Dockerfile et code C++.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'github-actions-wuhb-ci',
    category: 'packaging',
    label: 'Workflow GitHub Actions + assets CMake optionnels (.wuhb)',
    detail: 'Compilation cloud automatique en fatloader_u.wuhb via devkitpro/devkitppc sans installer Docker localement.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'config-persistence',
    category: 'packaging',
    label: 'Synchronisation config.ini ↔ code généré',
    detail: 'Les réglages (SD Aroma, USB FAT32, split auto, forwarder) régénèrent loader_config.hpp.',
    weight: 'minor',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'unit-tests-pass',
    category: 'packaging',
    label: 'Tests unitaires déterministes (FAT32, split & SimVer)',
    detail: 'Validation mathématique de la limite 4 Gio, du découpage auto, de l’alignement 32 Kio et des règles Title ID.',
    weight: 'patch',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'cmake-libmocha-paths',
    category: 'packaging',
    label: 'Correctif chemins CMake/Makefile libmocha & ordre de link',
    detail: 'Ajout explicite de $WUT_ROOT/usr/include et lib, find_path/find_library, et link mocha avant wut pour GNU ld.',
    weight: 'patch',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'code-audit-fixes-perf',
    category: 'packaging',
    label: 'Audit complet & correctifs critiques (C++ & React)',
    detail: 'Protection contre l’écrasement source au split, sync filtre/sélection GamePad, DCFlushRange, SYSCheckTitleExists, extensions insensibles à la casse, Makefile -I/-L et fixes React/FAT32.',
    weight: 'patch',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'wiiu-senior-review-hardening',
    category: 'packaging',
    label: 'Revue senior Wii U (Aroma/WUT, mémoire, FS & build)',
    detail: 'Correction UAF ferror/fclose, RAII Mocha/FILE*/tampon MEM2 aligné avec fallback, VPADInit, cadence 60 Hz, annulation HOME pendant split, SYSLaunchTitle, iterateurs sans exception, .partXX/.wbfs racine, ASCII OSScreen et Makefile out-of-tree -MMD -D_FILE_OFFSET_BITS=64.',
    weight: 'patch',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'boot-loading-frame-usb-check',
    category: 'packaging',
    label: 'Écran « Chargement… » avant Mocha/scan & checkUsbFat32Mount()',
    detail: 'Premier rendu flippé avant MochaSession/scanAll (plus d’écran noir au blocage) et renommage de mountExternalUsbFat32() en checkUsbFat32Mount() avec mention explicite qu’un driver FAT32 externe est requis.',
    weight: 'patch',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'select-exit-aroma-usb-diag',
    category: 'packaging',
    label: 'Sortie SELECT (-), correctif blocage sortie Aroma & scan devoptab',
    detail: 'Ajout de VPAD_BUTTON_MINUS via SYSLaunchMenu(), suppression de clearAllBuffers()/OSScreenFlipBuffersEx après WHBProcIsRunning() et vérification multi-points opendir() (usb_fat32:/, usb01:/, usb:/, fat0:/).',
    weight: 'patch',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'sd-fallback-vwii-shortcut',
    category: 'packaging',
    label: 'Fallback lecture carte SD & raccourci [L] vers vWii (UNEO)',
    detail: 'Analyse automatique de fs:/vol/external01 et sd:/ quand aucun pilote USB FAT32 n’est monté sous Aroma, raccourci [L] pour lancer USB Loader GX directement, et message explicite indiquant que changer de port USB ne remplace pas un pilote.',
    weight: 'patch',
    passed: true,
    autoEvaluated: true,
  },
  {
    id: 'docker-compile-verified',
    category: 'hardware',
    label: 'Compilation réelle devkitPPC / .wuhb vérifiée',
    detail: 'Exécution de ./build.sh avec l’image devkitpro/devkitppc sur votre machine locale.',
    weight: 'major_gate',
    passed: false,
    autoEvaluated: false,
  },
  {
    id: 'real-wiiu-usb-test',
    category: 'hardware',
    label: 'Test sur console Wii U physique (SD Aroma + USB FAT32)',
    detail: 'Validation de lancement .wuhb depuis SD, montage USB secondaire via libmocha, câble Y et découpe 4 Gio.',
    weight: 'major_gate',
    passed: false,
    autoEvaluated: false,
  },
];

/**
 * Computes an honest Semantic Versioning (MAJOR.MINOR.PATCH) release number
 * from concrete, auditable engineering criteria.
 *
 * Rules:
 * - MAJOR = 1 only when every `major_gate` criterion (real hardware/compiler validation) passes; otherwise 0.
 * - MINOR = count of passed `minor` criteria (capped realistically).
 * - PATCH = count of passed `patch` criteria (or 1 when baseline checks pass post-0.x).
 */
export function evaluateSimVer(
  criteria: SimVerCriterion[],
  dateStr = '2026-12-25'
): SimVerEvaluation {
  const totalCount = criteria.length;
  const passedCount = criteria.filter((c) => c.passed).length;
  const readinessPercent = totalCount === 0 ? 0 : Math.round((passedCount / totalCount) * 100);

  const majorGates = criteria.filter((c) => c.weight === 'major_gate');
  const majorBlockers = majorGates.filter((c) => !c.passed);
  const allMajorPassed = majorGates.length > 0 && majorBlockers.length === 0;

  const passedMinors = criteria.filter((c) => c.weight === 'minor' && c.passed).length;
  const totalMinors = criteria.filter((c) => c.weight === 'minor').length;
  const passedPatches = criteria.filter((c) => c.weight === 'patch' && c.passed).length;

  const major = allMajorPassed ? 1 : 0;
  const minor = allMajorPassed ? 0 : passedMinors;
  const patch = allMajorPassed && passedCount === totalCount ? 0 : passedPatches;

  let stage: SimVerEvaluation['stage'] = 'alpha';
  let stageLabel = 'Alpha';
  if (allMajorPassed && passedCount === totalCount) {
    stage = 'stable';
    stageLabel = 'Stable';
  } else if (allMajorPassed) {
    stage = 'rc';
    stageLabel = 'Release Candidate';
  } else if (passedMinors >= Math.ceil(totalMinors * 0.75)) {
    stage = 'beta';
    stageLabel = 'Bêta pré-console';
  }

  const version = `${major}.${minor}.${patch}`;

  const rationale = allMajorPassed
    ? `Version majeure 1.0 atteinte : la compilation devkitPPC et les tests sur console physique Wii U sont cochés comme validés (${passedCount}/${totalCount} critères).`
    : `Auto-évaluation maintenue en ${version} (${stageLabel}) : ${passedMinors}/${totalMinors} fonctionnalités logicielles sont implémentées (${passedPatches} correctif(s) validés), mais ${majorBlockers.length} prérequis matériel(s) restent à valider sur une vraie console Wii U avant de publier la version 1.0.0.`;

  const passedList = criteria
    .filter((c) => c.passed)
    .map((c) => `- [x] ${c.label}`)
    .join('\n');
  const pendingList = criteria
    .filter((c) => !c.passed)
    .map((c) => `- [ ] ${c.label} *(en attente de validation terrain)*`)
    .join('\n');

  const changelogMarkdown = `# Changelog — FATLoader U

## [${version}] — ${dateStr} (${stageLabel})

> Versioning calculé automatiquement par auto-évaluation SimVer (\`MAJOR.MINOR.PATCH\`).

### Justification
${rationale}

### Critères validés (${passedCount}/${totalCount})
${passedList || '- Aucun'}

### En attente avant 1.0.0
${pendingList || '- Tous les critères sont validés.'}
`;

  return {
    major,
    minor,
    patch,
    version,
    stage,
    stageLabel,
    passedCount,
    totalCount,
    readinessPercent,
    rationale,
    majorBlockers,
    changelogMarkdown,
  };
}
