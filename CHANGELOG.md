# Changelog — FATLoader U

## [0.11.5] — 2026-12-25 (Bêta pré-console)

> Versioning calculé automatiquement par auto-évaluation SimVer (`MAJOR.MINOR.PATCH`).

### Justification
Auto-évaluation maintenue en 0.11.5 (Bêta pré-console) : 11/11 fonctionnalités logicielles sont implémentées (5 correctif(s) validés), mais 2 prérequis matériel(s) restent à valider sur une vraie console Wii U avant de publier la version 1.0.0.

### Critères validés (16/18)
- [x] Paquet Aroma .wuhb sur carte SD (FAT32 MBR)
- [x] Séparation SD (fs:/vol/external01) et USB FAT32 (libmocha)
- [x] Analyseur Wii U (code/content/meta & .wua)
- [x] Garde-fou limite FAT32 (4 Gio - 1 octet)
- [x] Découpeur automatique > 4 Gio (C++ & navigateur)
- [x] Découpage WBFS aligné 32 Kio (.wbfs/.wbf1)
- [x] Import réel de dossier USB dans le navigateur
- [x] Passage vWii vers forwarder UNEO (USB Loader GX)
- [x] Export réel du projet source en archive ZIP
- [x] Workflow GitHub Actions + assets CMake optionnels (.wuhb)
- [x] Synchronisation config.ini ↔ code généré
- [x] Tests unitaires déterministes (FAT32, split & SimVer)
- [x] Correctif chemins CMake/Makefile libmocha & ordre de link
- [x] Audit complet & correctifs critiques (C++ & React)
- [x] Revue senior Wii U (Aroma/WUT, mémoire, FS & build)
- [x] Écran « Chargement… » avant Mocha/scan & checkUsbFat32Mount()

### En attente avant 1.0.0
- [ ] Compilation réelle devkitPPC / .wuhb vérifiée *(en attente de validation terrain)*
- [ ] Test sur console Wii U physique (SD Aroma + USB FAT32) *(en attente de validation terrain)*

### Correctifs 0.11.5
- Premier écran « Chargement… » dessiné et flippé avant `MochaSession`, `checkUsbFat32Mount()` et `scanner.scanAll()` ; vérification et scan initiaux différés dans la boucle après la première frame.
- `mountExternalUsbFat32()` renommée en `checkUsbFat32Mount()` (ne réalise aucun montage interne) avec messages explicites dans le statut et l’UI vide indiquant qu’un driver FAT32 externe est requis.
