#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -e "console.log(JSON.parse(require('fs').readFileSync('manifest.json','utf8')).version)")"
mkdir -p dist
OUT_XPI="dist/paper-ielts-reader-${VERSION}.xpi"
rm -f "$OUT_XPI"

zip -r "$OUT_XPI" manifest.json bootstrap.js prefs.js content locale -x "*.DS_Store"
echo "Built XPI: ${ROOT_DIR}/${OUT_XPI}"
