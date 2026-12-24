#!/bin/zsh
# DEMO_DIR=<private folder> zsh crop-series3-cards.sh   -> ../assets/cards/*.png
# Crops the shots that capture-repeat.mjs (1440x900 at 2x), capture-harness.mjs (1440x1000) and capture-browser.mjs (1700x900) saved in $DEMO_DIR/shots.
# Each line: shot, x, y, width, height (CSS px), card name. Edit the numbers if the UI layout moves.
set -e
: "${DEMO_DIR:?set DEMO_DIR}"
OUT="$(cd "$(dirname "$0")" && pwd)/../assets/cards"; mkdir -p "$OUT"; cd "$DEMO_DIR/shots"
c() { ffmpeg -v error -y -i "$1.png" -vf "crop=$(($4*2)):$(($5*2)):$(($2*2)):$(($3*2))" "$OUT/$6.png"; }
# px crop (2x pixels): shot, x, y, w, h, out file in the shots folder
p() { ffmpeg -v error -y -i "$1.png" -vf "crop=$4:$5:$2:$3" "$6.png"; }
# series-09, work that repeats
c P-newtask   384  40 672 820 repeat-newtask
c P-floor     250 235 830 520 repeat-floor
c P-board     255 120 805 420 repeat-board
c P-bar       320 120 1000 395 repeat-bar
c P-round     320 357 1000 196 P-round-a; mv "$OUT/P-round-a.png" .
c P-round     320 598 1000 205 P-round-b; mv "$OUT/P-round-b.png" .
ffmpeg -v error -y -i P-round-a.png -i P-round-b.png -filter_complex "vstack" "$OUT/repeat-round.png"
# series-10, mixed harnesses
c H-board     255 355 805 290 harness-people
for t in po se qa; do p H-type-$t 0 0 718 218 H-ty-$t; done
ffmpeg -v error -y -i H-ty-po.png -i H-ty-se.png -i H-ty-qa.png -filter_complex "vstack=inputs=3" "$OUT/harness-types.png"
cp H-harnesses.png "$OUT/harness-page.png"
for h in claude gemini codex; do p H-tier-$h 0 10 1024 75 H-ha-$h; p H-tier-$h 0 375 1024 255 H-hb-$h; done
ffmpeg -v error -y -i H-ha-claude.png -i H-hb-claude.png -i H-ha-gemini.png -i H-hb-gemini.png -i H-ha-codex.png -i H-hb-codex.png -filter_complex "vstack=inputs=6" "$OUT/harness-tiers.png"
# series-12, the test browser
c B-pane-04   240  55 1460 700 browser-pane-a
c B-pane-12   240  55 1460 700 browser-pane-b
c B-tab-17    435 383 1045 517 browser-tab-applied
c B-tab-25    435 383 1045 517 browser-tab-done
