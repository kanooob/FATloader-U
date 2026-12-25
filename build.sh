#!/usr/bin/env bash
set -euo pipefail

echo "=== Compilation FATLoader U v0.11.6 (Aroma SD -> USB FAT32) ==="
if ! command -v docker >/dev/null 2>&1; then
  echo "Docker introuvable. Utilisez GitHub Actions (.github/workflows/build-wuhb.yml) ou devkitPPC local avec libmocha."
  exit 1
fi

docker build -t fatloader-u-builder .
docker run --rm -v "$(pwd)":/out fatloader-u-builder bash -lc '
  test -f /project/build/fatloader_u.wuhb
  cp /project/build/fatloader_u.wuhb /out/fatloader_u.wuhb
  ls -lh /out/fatloader_u.wuhb
'
echo ""
echo "IMPORTANT : copiez UNIQUEMENT les fichiers suivants sur la carte SD FAT32 (pas les fichiers .cpp) :"
echo "  - sd:/wiiu/apps/fatloader_u/fatloader_u.wuhb"
echo "  - sd:/wiiu/apps/fatloader_u/config.ini"
