#!/bin/zsh
# DEMO_DIR=<private folder> zsh crop-series2-cards.sh   -> ../assets/cards/*.png
# Crops the full-viewport shots (1440 CSS px wide at 2x) that capture-race.mjs (1440x1000), capture-team.mjs and capture-rewind.mjs
# (1100x900 for the rewind ones) saved in $DEMO_DIR/shots. Each line: shot, x, y, width, height (CSS px), card name. Edit the numbers if the UI layout moves.
set -e
: "${DEMO_DIR:?set DEMO_DIR}"
OUT="$(cd "$(dirname "$0")" && pwd)/../assets/cards"; mkdir -p "$OUT"; cd "$DEMO_DIR/shots"
c() { ffmpeg -v error -y -i "$1.png" -vf "crop=$(($4*2)):$(($5*2)):$(($2*2)):$(($3*2))" "$OUT/$6.png"; }
# series-05, race
c R-newtask   384 100 672 660 race-newtask
c R-working   270 300 780 500 race-working
c R-compare   540 270 840 330 race-compare
c R-kept      540 270 840 330 race-kept
# series-06, reviewer and QA
c T-idle      255 215 790 540 team-idle
# the "Visitors" box is painted over with the page colour in the floor card
ffmpeg -v error -y -i T-hired.png -vf "drawbox=x=500:y=1340:w=300:h=90:color=0xF6F7FB:t=fill" T-hired-nv.png
c T-hired-nv  255 225 790 500 team-hired
c T-hired     250 715 300 175 team-wall
c T-flow      305 415 1025 485 team-flow
c T-review-top 540 205 840 270 team-summary
# series-08, rewind
c W-turns     250 300 800 480 rewind-turns
c W-replay-2  250 300 800 480 rewind-replay
c W-rewind    250 300 800 540 rewind-confirm
c W-after-conversation 250 305 800 300 rewind-after
