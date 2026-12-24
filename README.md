# FATLoader U v0.11.4 (Bêta pré-console)

Application homebrew **Aroma (fatloader_u.wuhb)** exécutée depuis la **carte SD de la Wii U** pour lire des jeux sur un **second périphérique externe FAT32** et découper automatiquement les fichiers dépassant **4 Gio**.

> **Important :** ce dépôt contient du **code source C++**. Copier ce dossier tel quel sur la carte SD **ne fait apparaître aucune application** sur la Wii U. Compilez d’abord `fatloader_u.wuhb` avec l’une des deux options ci-dessous.

## Option 1 — Compiler sans rien installer (GitHub Actions)
1. Créez un dépôt vide sur GitHub et importez tout le contenu de ce dossier (y compris `.github/workflows/build-wuhb.yml`).
2. Ouvrez l’onglet **Actions** : la compilation `devkitpro/devkitppc` + `libmocha` démarre automatiquement.
3. Téléchargez l’artefact **`fatloader_u-sd-card`** et extrayez son contenu dans `sd:/wiiu/apps/fatloader_u/`.

## Option 2 — Compiler localement (Docker)
```bash
chmod +x build.sh
./build.sh
```

## Installation finale sur la carte SD Wii U (FAT32 MBR)
- La carte SD utilisée par la Wii U et **Aroma** doit être formatée en **FAT32 (MBR, clusters 32 Kio)**.
- La Wii U n’utilise son format propriétaire chiffré (**WFS**) que pour sa mémoire interne (MLC) et les disques USB formatés par la console — jamais sur la carte SD.
- Déposez **uniquement** :
  - `sd:/wiiu/apps/fatloader_u/fatloader_u.wuhb`
  - `sd:/wiiu/apps/fatloader_u/config.ini`

## Second périphérique externe (USB FAT32)
- Point de montage configuré : `usb_fat32:/` via **libmocha** (`Mocha_InitLibrary()`) + **libmocha + fatfs (USB FAT32)**.
- Utilisez impérativement un **câble Y USB** pour tout disque dur mécanique 2,5".

## Découpe automatique > 4 Gio
- Implémentée dans `src/fs/fat32_splitter.cpp` avec un tampon streaming aligné de **4 Mio** en RAM MEM2 (fallback dynamique en cas de fragmentation).
- Frontière par défaut : `4294934528` octets (alignée 32 Kio pour `.wbfs` / `.wbf1..wbf9`, ou `.part00` / `.part01`).
- Bouton **[R]** sur le GamePad (ou automatique au lancement **[A]** si `auto_split_over_4gb=true`). Annulation propre via **[B]** ou **HOME**.

## Auto-évaluation SimVer
Auto-évaluation maintenue en 0.11.4 (Bêta pré-console) : 11/11 fonctionnalités logicielles sont implémentées (4 correctif(s) validés), mais 2 prérequis matériel(s) restent à valider sur une vraie console Wii U avant de publier la version 1.0.0.
