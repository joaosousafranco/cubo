#!/bin/zsh
# CUBO_REPO=<checkout> DEMO_DIR=<private folder> zsh reset-series2.sh <race|team|rewind>
# Fresh demo office on port 4617 (new temporary CUBO_HOME, never ~/.cubo) for series clips 5, 6 and 8: the Harbor Shop git floor
# (src/cart.ts) with the demo ACP agent as every harness, and the staff each clip needs (setup-series2.mjs).
set -e
umask 077
: "${DEMO_DIR:?set DEMO_DIR to a private folder: export DEMO_DIR=\$(mktemp -d /tmp/cubo-demo.XXXXXX)}"
[ -d "$DEMO_DIR" ] && [ -O "$DEMO_DIR" ] || { echo "DEMO_DIR must be a folder you own" >&2; exit 1; }
chmod 700 "$DEMO_DIR"
source ~/.nvm/nvm.sh; (cd "${CUBO_REPO:?}" && nvm use >/dev/null 2>&1) || true
PIDS=$(lsof -ti tcp:4617 2>/dev/null || true); [ -n "$PIDS" ] && kill $PIDS; sleep 1
node -e "require('fs').rmSync(process.argv[1],{recursive:true,force:true})" "$DEMO_DIR/demo"
find "$DEMO_DIR/scripts" -maxdepth 1 -name "demo-script.json.variant-*" -delete
mkdir -p "$DEMO_DIR/demo/harbor-shop" && cd "$DEMO_DIR/demo/harbor-shop" && git init -q -b main
printf '# Harbor Shop\nA small online shop: catalogue, cart and checkout.\n' > README.md
mkdir -p src && printf 'export const cart: { sku: string; price: number }[] = [];\n' > src/cart.ts
git add -A && git -c user.name=Demo -c user.email=demo@example.com commit -qm "Initial shop"
export CUBO_HOME=$(mktemp -d "$DEMO_DIR/home.XXXX")
touch "$CUBO_HOME/.cubo-test-home"   # DEMO_DIR may be outside the system temp folder; the marker says this is a test home
node "${CUBO_REPO:?set CUBO_REPO to the cubo checkout}/scripts/lib/fake-office-home.mjs" seed "$CUBO_HOME"   # the fake agent is the office harness before any floor opens (the setup scripts then switch to the demo agents)
export CUBO_PORT=4617 DEMO_SCRIPT="$DEMO_DIR/scripts/demo-script.json"
cd "${CUBO_REPO:?set CUBO_REPO to the cubo checkout}/packages/core-api"
nohup npm start -- --no-open > "$DEMO_DIR/demo.log" 2>&1 &
sleep 12
cd "$DEMO_DIR/scripts" && node setup1.mjs >/dev/null && node series2-script.mjs && node setup-series2.mjs "${1:?race, team or rewind}"
echo ready
