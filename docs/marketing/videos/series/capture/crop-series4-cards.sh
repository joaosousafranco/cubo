#!/bin/zsh
# DEMO_DIR=<private folder> zsh crop-series4-cards.sh   -> ../assets/cards/attention-*.png
# Crops the shots that capture-attention.mjs saved in $DEMO_DIR/shots (1440x900 CSS px at 2x). Each line: shot, x, y, width, height (CSS px), card name.
set -e
: "${DEMO_DIR:?set DEMO_DIR}"
OUT="$(cd "$(dirname "$0")" && pwd)/../assets/cards"; mkdir -p "$OUT"; cd "$DEMO_DIR/shots"
c() { ffmpeg -v error -y -i "A-$1.png" -vf "crop=$(($4*2)):$(($5*2)):$(($2*2)):$(($3*2))" "$OUT/$6.png"; }
c floor    240   0 1200 520 attention-floor
c decide   865   0  575 470 attention-decide
c updates  865   0  575 560 attention-updates
c health   865   0  575 200 attention-health
c allowed  865   0  575 470 attention-allowed
