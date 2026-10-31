#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
mkdir -p images

echo "==> Rendering PlantUML diagrams to images/ ..."
plantuml -tpng diagrams/puml/*.puml -o "$PWD/images"

echo "Done! Generated PNG images are in images/ directory:"
ls -lh images/*.png
