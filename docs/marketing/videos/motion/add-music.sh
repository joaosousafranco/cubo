#!/usr/bin/env bash
# Adds the music to a silent launch video: copies the video stream as it is, mixes in a cut of the track
# (loudness about -16 LUFS, 0.5 s fade in, 1.5 s fade out ending with the video) as AAC 192 kbps.
#   bash add-music.sh <silent.mp4> <out.mp4> <start-seconds> [music.mp3]
# The track defaults to assets/audio/beauty-flow-excerpt.mp3 (see ../README.md for its licence and credit line).
# Starts used for the current videos: launch-30s 8.889, launch-reel 100, demo-30s 20, give-a-team-a-task 40,
# the-review-desk 60, the-attention-center 75.
set -euo pipefail
[ $# -ge 3 ] || { echo "usage: bash add-music.sh <silent.mp4> <out.mp4> <start-seconds> [music.mp3]" >&2; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"
video="$1"; out="$2"; start="$3"; music="${4:-$here/assets/audio/beauty-flow-excerpt.mp3}"
ffmpeg="${FFMPEG:-$(command -v ffmpeg || echo /opt/homebrew/bin/ffmpeg)}"
ffprobe="${FFPROBE:-$(dirname "$ffmpeg")/ffprobe}"
dur="$("$ffprobe" -v error -show_entries format=duration -of default=nw=1:nk=1 "$video")"
fade_out_at="$(awk -v d="$dur" 'BEGIN { printf "%.3f", d - 1.5 }')"
"$ffmpeg" -v error -y -i "$video" -ss "$start" -t "$dur" -i "$music" \
  -map 0:v:0 -map 1:a:0 -c:v copy \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:st=0:d=0.5,afade=t=out:st=${fade_out_at}:d=1.5,atrim=end=${dur}" \
  -c:a aac -b:a 192k -ar 48000 -ac 2 -t "$dur" -movflags +faststart "$out"
