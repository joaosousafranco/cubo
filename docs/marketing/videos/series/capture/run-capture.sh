#!/bin/zsh
# CUBO_REPO=<checkout> DEMO_DIR=<private folder> zsh run-capture.sh
# Fresh demo office, then every capture script in order, then the card crops (../assets/cards). See ../README.md.
set -e
here="$(cd "$(dirname "$0")" && pwd)"
: "${DEMO_DIR:?set DEMO_DIR}"
mkdir -p "$DEMO_DIR/shots" "$DEMO_DIR/bin" && ln -sf "$(which node)" "$DEMO_DIR/bin/node"
cp "$here"/*.mjs "$here"/*.sh "$DEMO_DIR/scripts/"   # after copying ../../recording to $DEMO_DIR/scripts and linking node_modules
cd "$DEMO_DIR/scripts" && node series-script.mjs 2>/dev/null || true
zsh reset-series.sh
node capture-launch.mjs && node capture-folder.mjs && node capture-folder2.mjs && node capture-folder3.mjs
zsh "$here/crop-series-cards.sh"
