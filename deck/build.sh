#!/bin/sh
# Renders deck.html to a three-page 16:9 PDF with headless Chrome, plus PNG previews.
# Usage: sh deck/build.sh
set -e
cd "$(dirname "$0")"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
OUT="Akshat-Karkar-CampusFest-Sponsorship-Strategy.pdf"
"$CHROME" --headless=new --disable-gpu --no-pdf-header-footer --allow-file-access-from-files \
  --virtual-time-budget=4000 --print-to-pdf="$OUT" "file://$PWD/deck.html" 2>/dev/null
mkdir -p preview
if command -v pdftoppm >/dev/null 2>&1; then pdftoppm -r 96 -png "$OUT" preview/slide; fi
echo "wrote deck/$OUT"
