# Changelog — FATLoader U

## [0.11.7] — 2026-12-25 (Bêta pré-console)

> Versioning calculé automatiquement par auto-évaluation SimVer (`MAJOR.MINOR.PATCH`).

### Justification
Auto-évaluation maintenue en 0.11.7 (Bêta pré-console) : 11/11 fonctionnalités logicielles sont implémentées (7 correctif(s) validés), mais 2 prérequis matériel(s) restent à valider sur une vraie console Wii U avant de publier la version 1.0.0.

### Critères validés (18/20)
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
- [x] Sortie SELECT (-), correctif blocage sortie Aroma & scan devoptab
- [x] Fallback lecture carte SD & raccourci [L] vers vWii (UNEO)

### En attente avant 1.0.0
- [ ] Compilation réelle devkitPPC / .wuhb vérifiée *(en attente de validation terrain)*
- [ ] Test sur console Wii U physique (SD Aroma + USB FAT32) *(en attente de validation terrain)*

### Correctifs 0.11.7
- Fallback automatique sur la carte SD (`fs:/vol/external01` / `sd:/`) lorsque aucun point de montage USB FAT32 n’existe sous Aroma.
- Ajout du raccourci **[L]** sur le GamePad pour lancer directement **vWii / USB Loader GX (`UNEO`)** sans dépendre du montage USB côté Wii U.
- Message à l’écran clarifié : **changer de port USB ne résout pas l’absence de pilote USB FAT32** intégré sous Aroma (contrairement au cIOS en mode vWii).
