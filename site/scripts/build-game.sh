#!/usr/bin/env bash
# Build the game from the repository root and place it under public/play/,
# where the Worker serves it at /play/. The result is a copy of the root's
# dist/, so the site always ships exactly what `npm run build` produces.
# Run from anywhere: bash site/scripts/build-game.sh
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
root="$(cd "$here/.." && pwd)"

cd "$root"
npm run build

rm -rf "$here/public/play"
mkdir -p "$here/public/play"
cp -R "$root/dist/." "$here/public/play/"

echo "public/play now holds $(find "$here/public/play" -type f | wc -l | tr -d ' ') files"
