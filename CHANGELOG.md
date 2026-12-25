# Changelog — FATLoader U

## [0.11.6] — 2026-12-25 (Bêta pré-console)

> Versioning calculé automatiquement par auto-évaluation SimVer (`MAJOR.MINOR.PATCH`).

### Justification
Auto-évaluation maintenue en 0.11.6 (Bêta pré-console) : 11/11 fonctionnalités logicielles sont implémentées (6 correctif(s) validés), mais 2 prérequis matériel(s) restent à valider sur une vraie console Wii U avant de publier la version 1.0.0.

### Critères validés (17/19)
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

### En attente avant 1.0.0
- [ ] Compilation réelle devkitPPC / .wuhb vérifiée *(en attente de validation terrain)*
- [ ] Test sur console Wii U physique (SD Aroma + USB FAT32) *(en attente de validation terrain)*

### Correctifs 0.11.6
- Ajout du bouton **SELECT (`-` / `VPAD_BUTTON_MINUS`)** pour quitter proprement vers le menu Wii U via `SYSLaunchMenu()` (également actif pour annuler un découpage en cours).
- Correction du blocage à la sortie sous Aroma : suppression de `clearAllBuffers()` / `OSScreenFlipBuffersEx()` après `while (WHBProcIsRunning())`, arrêt des flips écran pendant `exitTransitionPending`, et libération de Mocha avant `SYSLaunchMenu()` / transition vWii.
- Diagnostic USB FAT32 amélioré : détection multi-points via `opendir()` (`usb_fat32:/`, `usb01:/`, `storage_usb01:/`, `usb:/`, `usb0:/`, `usb1:/`, `fat0:/`) et explication explicite dans l’UI vide (la vWii lit le disque grâce au cIOS, mais Aroma ne fournit pas de driver USB FAT32 intégré).
