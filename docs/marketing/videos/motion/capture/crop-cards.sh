#!/bin/zsh
# DEMO_DIR=<private folder> zsh crop-cards.sh   -> assets/cards/*.png
# Crops the full-viewport shots that capture-shots.mjs saved in $DEMO_DIR/shots (1440x900 CSS px at 2x) into the cards.
# Each line: shot, x, y, width, height (CSS px, the page at 1440 wide), card name. Edit the numbers if the UI layout moves.
set -e
: "${DEMO_DIR:?set DEMO_DIR}"
OUT="$(cd "$(dirname "$0")/.." && pwd)/assets/cards"; mkdir -p "$OUT"; cd "$DEMO_DIR/shots"
c() { ffmpeg -v error -y -i "full-$1.png" -vf "crop=$(($4*2)):$(($5*2)):$(($2*2)):$(($3*2))" "$OUT/$6.png"; }
c floor-idle      265 255 785 480 floor-idle
c delegating      265 255 785 480 floor-delegating
c needs-you       265 255 785 480 floor-attention
c delegating-wall 250 712 300 180 wall
c needs-you      1076 104 320 300 approval
c attention       864   0 576 270 attention
c newtask         384  45 672 810 newtask
c review-top      545 205 830 660 packet
c review-merge    545 200 830 690 diffmerge
c harnesses       265 162 357 430 h-claude
c harnesses       639 162 358 430 h-gemini
c harnesses      1013 162 358 430 h-codex
c harnesses       265 609 357 412 h-opencode
c harnesses       639 609 358 412 h-goose
