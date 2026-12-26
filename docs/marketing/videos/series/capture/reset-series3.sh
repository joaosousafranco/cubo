#!/bin/zsh
# CUBO_REPO=<checkout> DEMO_DIR=<private folder> zsh reset-series3.sh <repeat|harness|browser>
# Fresh demo office on port 4617 (new temporary CUBO_HOME, never ~/.cubo) for series clips 9, 10 and 12.
#   repeat:  the "Launch" floor of clip 1 (a Community Manager), with comments/launch-post.md committed for it to read
#   harness: the Harbor Shop floor, the product owner, engineer and QA types on Claude Code, Gemini CLI and Codex (none is started)
#   browser: the Harbor Shop floor with a product owner and a QA, and the shop page served on http://localhost:4733 for the QA to test
set -e
umask 077
: "${DEMO_DIR:?set DEMO_DIR to a private folder: export DEMO_DIR=\$(mktemp -d /tmp/cubo-demo.XXXXXX)}"
[ -d "$DEMO_DIR" ] && [ -O "$DEMO_DIR" ] || { echo "DEMO_DIR must be a folder you own" >&2; exit 1; }
chmod 700 "$DEMO_DIR"
source ~/.nvm/nvm.sh; (cd "${CUBO_REPO:?}" && nvm use >/dev/null 2>&1) || true
PART="${1:?repeat, harness or browser}"
PIDS=$(lsof -ti tcp:4617 2>/dev/null || true); [ -n "$PIDS" ] && kill $PIDS   # the previous demo office
OLD=$(cat "$DEMO_DIR/shop.pid" 2>/dev/null || true); [ -n "$OLD" ] && kill $OLD 2>/dev/null || true   # only the shop page this script started
if lsof -ti tcp:4733 >/dev/null 2>&1; then echo "port 4733 is in use by something else: free it, the QA tests the shop page there" >&2; exit 1; fi
sleep 1
node -e "require('fs').rmSync(process.argv[1],{recursive:true,force:true})" "$DEMO_DIR/demo"
find "$DEMO_DIR/scripts" -maxdepth 1 -name "demo-script.json.variant-*" -delete
git_init() { git init -q -b main && git add -A && git -c user.name=Demo -c user.email=demo@example.com commit -qm "$1"; }
if [ "$PART" = repeat ]; then
  mkdir -p "$DEMO_DIR/demo/launch/docs" "$DEMO_DIR/demo/launch/comments" && cd "$DEMO_DIR/demo/launch"
  printf '# Launch\nThe strategy and the posts for the launch.\n' > README.md && printf '# Strategy\nTwo short posts a week; answer every comment within a day.\n' > docs/STRATEGY.md
  printf 'Ana: Does it work with any ACP harness?\nRui: Is it all local?\nLuz: Looks great, where is the repository?\n' > comments/launch-post.md
  git_init "Start the launch folder"
  mkdir -p "$DEMO_DIR/demo/fit-out" && printf 'Colour palette: warm white, harbour blue, oak.\n' > "$DEMO_DIR/demo/fit-out/notes.txt"
else
  mkdir -p "$DEMO_DIR/demo/harbor-shop/src" "$DEMO_DIR/demo/harbor-shop/site" && cd "$DEMO_DIR/demo/harbor-shop"
  printf '# Harbor Shop\nA small online shop: catalogue, cart and checkout.\n' > README.md
  printf 'export const cart: { sku: string; price: number }[] = [];\n' > src/cart.ts
  cp "$DEMO_DIR/scripts/shop-page.html" site/index.html
  git_init "Initial shop"
fi
export CUBO_HOME=$(mktemp -d "$DEMO_DIR/home.XXXX")
touch "$CUBO_HOME/.cubo-test-home"   # DEMO_DIR may be outside the system temp folder; the marker says this is a test home
node "${CUBO_REPO:?set CUBO_REPO to the cubo checkout}/scripts/lib/fake-office-home.mjs" seed "$CUBO_HOME"   # the fake agent is the office harness before any floor opens (the setup scripts then switch to the demo agents)
export CUBO_PORT=4617 DEMO_SCRIPT="$DEMO_DIR/scripts/demo-script.json"
cd "${CUBO_REPO:?set CUBO_REPO to the cubo checkout}/packages/core-api"
nohup npm start -- --no-open > "$DEMO_DIR/demo.log" 2>&1 &
if [ "$PART" = browser ]; then (cd "$DEMO_DIR/demo/harbor-shop/site" && nohup node "$DEMO_DIR/scripts/serve-shop.mjs" 4733 > "$DEMO_DIR/shop.log" 2>&1 & echo $! > "$DEMO_DIR/shop.pid"); fi
sleep 12
cd "$DEMO_DIR/scripts"
if [ "$PART" = repeat ]; then node setup-series.mjs >/dev/null && node setup-series3.mjs repeat; else node setup1.mjs >/dev/null && node setup-series3.mjs "$PART"; fi
node series3-script.mjs
echo ready
