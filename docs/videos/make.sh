#!/bin/zsh
# zsh docs/videos/make.sh <video|all> [en|pt|both]
# Starts a fresh throwaway office for the video, films it with record.mjs and builds the MP4 and still image into
# packages/console/public/videos/ with build.mjs. Needs the repository built (npm run build) and ffmpeg.
set -e
HERE=${0:A:h}
VIDEOS=(overview giveTask team review library harnesses)
WHICH=${1:?usage: make.sh <overview|giveTask|team|review|library|harnesses|all> [en|pt|both]}
LANGS=(en pt); [ "${2:-both}" != both ] && LANGS=(${2})
[ "$WHICH" != all ] && VIDEOS=($WHICH)
source ~/.nvm/nvm.sh; (cd "$HERE/../.." && nvm use >/dev/null 2>&1) || true
for video in $VIDEOS; do
  for language in $LANGS; do
    mode=""; [ "$video" = review ] && mode=attention
    zsh "$HERE/start-office.sh" $language $mode >/dev/null
    export DEMO_DIR=$(cat ${TMPDIR:-/tmp}/cubo-docs-videos.dir)
    [ "$video" = library ] && node "$HERE/lib/prep-library.mjs"
    node "$HERE/record.mjs" $video $language
    node "$HERE/build.mjs" $video $language
  done
done
PIDS=$(lsof -ti tcp:4617 2>/dev/null || true); [ -n "$PIDS" ] && kill $PIDS
echo done
