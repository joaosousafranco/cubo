#!/bin/zsh
# DEMO_DIR=<private folder> zsh crop-series-cards.sh   -> ../assets/cards/*.png
# Crops the full-viewport shots (1440x900 CSS px at 2x) that capture-launch.mjs, capture-folder*.mjs saved in $DEMO_DIR/shots.
# Each line: shot, x, y, width, height (CSS px), card name. Edit the numbers if the UI layout moves.
set -e
: "${DEMO_DIR:?set DEMO_DIR}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/assets/cards"; mkdir -p "$OUT"; cd "$DEMO_DIR/shots"
c() { ffmpeg -v error -y -i "$1.png" -vf "crop=$(($4*2)):$(($5*2)):$(($2*2)):$(($3*2))" "$OUT/$6.png"; }
c L-idle         255 215 790 540 launch-idle
c L-newtask      384  40 672 820 launch-newtask
c L-wall-clean   255 215 790 445 launch-working
c L-wall-b       254 712 292 178 launch-wall
c L-review-top   548 205 826 330 launch-summary
c L-review-post  548 548 826 315 launch-post
c F-idle         255 215 790 540 fit-idle
c F-newtask      384  40 672 820 fit-newtask
c F-ready        255 215 790 540 fit-floor-ready
c F-ready       1076 104 320 330 fit-ready
c F-rev-proposal-diff 548 205 826 555 fit-diff
c F-rev-decision 548 525 826 185 fit-accept
