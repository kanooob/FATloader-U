# Changelog — FATLoader U

## [0.11.4] — 2026-12-24 (Bêta pré-console)

> Versioning calculé automatiquement par auto-évaluation SimVer (`MAJOR.MINOR.PATCH`).

### Justification
Auto-évaluation maintenue en 0.11.4 (Bêta pré-console) : 11/11 fonctionnalités logicielles sont implémentées (4 correctif(s) validés), mais 2 prérequis matériel(s) restent à valider sur une vraie console Wii U avant de publier la version 1.0.0.

### Critères validés (15/17)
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

### En attente avant 1.0.0
- [ ] Compilation réelle devkitPPC / .wuhb vérifiée *(en attente de validation terrain)*
- [ ] Test sur console Wii U physique (SD Aroma + USB FAT32) *(en attente de validation terrain)*
