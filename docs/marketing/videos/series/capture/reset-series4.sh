#!/bin/zsh
# CUBO_REPO=<checkout> DEMO_DIR=<private folder> zsh reset-series4.sh
# Fresh demo office on port 4617 (new temporary CUBO_HOME, never ~/.cubo) for series clip 4: the Harbor Shop floor with a product owner
# and three engineers (reset-series2.sh race), and the demo script of series4-script.mjs in place of the race's.
set -e
here="$(cd "$(dirname "$0")" && pwd)"
zsh "$here/reset-series2.sh" race
cd "$DEMO_DIR/scripts" && node series4-script.mjs
echo ready
