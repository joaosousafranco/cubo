#!/bin/zsh
# zsh docs/videos/make.sh <video|all> [en|pt|both]
# Starts a fresh throwaway office for the video, films it with record.mjs and builds the MP4 and still image into
# docs/videos/media/ with build.mjs. Needs the repository built (npm run build), ffmpeg and Piper (see README.md, Voice-over).
# Run it under the Node of .nvmrc (`nvm use` first): it does not switch Node itself.
set -e
HERE=${0:A:h}
VIDEOS=(overview giveTask team review library harnesses)
WHICH=${1:?usage: make.sh <overview|giveTask|team|review|library|harnesses|all> [en|pt|both]}
if [ "$WHICH" != all ]; then
  (( ${VIDEOS[(Ie)$WHICH]} )) || { echo "Unknown video '$WHICH': use one of ${VIDEOS} or all" >&2; exit 1; }
  VIDEOS=($WHICH)
fi
case "${2:-both}" in
  both) LANGS=(en pt) ;;
  en|pt) LANGS=(${2}) ;;
  *) echo "Unknown language '$2': use en, pt or both" >&2; exit 1 ;;
esac
# Check the tools before anything is made.
command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null || { echo "ffmpeg and ffprobe not found: install ffmpeg (see docs/videos/README.md)" >&2; exit 1; }
command -v ${CUBO_PIPER:-piper} >/dev/null || { echo "Piper not found: see docs/videos/README.md (Voice-over); set CUBO_PIPER to its path if it is not on PATH" >&2; exit 1; }
zsh "$HERE/lib/get-voices.sh" || { echo "The voices could not be downloaded or did not match their checksums. Offline? Connect once to fetch them (about 180 MB), or put the four files in \$CUBO_VOICES (see docs/videos/README.md, Voice-over)." >&2; exit 1; }
# A short temp path: the macOS per-user one would show on screen (the Add a floor dialog lists the folder).
export TMPDIR=/tmp
export DEMO_DIR=$(mktemp -d "/tmp/cubo-demo.XXXXXX")
# On every exit: stop the throwaway office (start-office.sh writes its PID in $DEMO_DIR/office.pid). The folder is removed
# when the run succeeded; after a failure it stays, because it holds fail.png and the office's log.
cleanup() {
  local code=$?
  [ -s "$DEMO_DIR/office.pid" ] && kill $(<"$DEMO_DIR/office.pid") 2>/dev/null || true
  if [ $code -eq 0 ]; then node -e "require('fs').rmSync(process.argv[1],{recursive:true,force:true})" "$DEMO_DIR" 2>/dev/null || true
  else echo "Kept $DEMO_DIR (fail.png, demo.log) for the failure above." >&2; fi
}
trap cleanup EXIT INT TERM
for video in $VIDEOS; do
  for language in $LANGS; do
    mode=""; [ "$video" = review ] && mode=attention; [ "$video" = overview ] && mode=shop
    node "$HERE/lib/narrate.mjs" $video $language
    zsh "$HERE/start-office.sh" $language $mode >/dev/null
    [ "$video" = library ] && node "$HERE/lib/prep-library.mjs"
    node "$HERE/record.mjs" $video $language
    node "$HERE/build.mjs" $video $language
  done
done
echo done
