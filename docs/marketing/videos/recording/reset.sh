#!/bin/zsh
# CUBO_REPO=<checkout> DEMO_DIR=<private folder> zsh reset.sh [empty]
# Fresh demo office on port 4617: new CUBO_HOME, fresh Harbor Shop repo, demo agent as every harness.
# Everything lives in DEMO_DIR, a private folder (mode 0700) made once with:  export DEMO_DIR=$(mktemp -d /tmp/cubo-demo.XXXXXX)
# so no other user of the computer can read the office's key from the log or plant files the scripts run.
set -e
umask 077
: "${DEMO_DIR:?set DEMO_DIR to a private folder: export DEMO_DIR=\$(mktemp -d /tmp/cubo-demo.XXXXXX)}"
[ -d "$DEMO_DIR" ] && [ -O "$DEMO_DIR" ] || { echo "DEMO_DIR must be a folder you own" >&2; exit 1; }
chmod 700 "$DEMO_DIR"
source ~/.nvm/nvm.sh; (cd "${CUBO_REPO:?}" && nvm use >/dev/null 2>&1) || true
PIDS=$(lsof -ti tcp:4617 2>/dev/null || true); [ -n "$PIDS" ] && kill $PIDS; sleep 1
node -e "require('fs').rmSync(process.argv[1],{recursive:true,force:true})" "$DEMO_DIR/demo"
mkdir -p "$DEMO_DIR/demo/harbor-shop" && cd "$DEMO_DIR/demo/harbor-shop" && git init -q -b main
printf '# Harbor Shop\nA small online shop: catalogue, cart and checkout.\n' > README.md
mkdir -p src && printf 'export const cart: { sku: string; price: number }[] = [];\n' > src/cart.ts
git add -A && git -c user.name=Demo -c user.email=demo@example.com commit -qm "Initial shop"
export CUBO_HOME=$(mktemp -d "$DEMO_DIR/home.XXXX")
export CUBO_PORT=4617 DEMO_SCRIPT="$DEMO_DIR/scripts/demo-script.json"
cd "${CUBO_REPO:?set CUBO_REPO to the cubo checkout}/packages/core-api"
nohup npm start -- --no-open > "$DEMO_DIR/demo.log" 2>&1 &
sleep 12
cd "$DEMO_DIR/scripts" && node setup1.mjs >/dev/null && node setup2.mjs $1 >/dev/null
echo ready
