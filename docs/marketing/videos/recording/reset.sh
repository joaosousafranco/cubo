#!/bin/zsh
# CUBO_REPO=<checkout> zsh reset.sh [empty]
# Fresh demo office on port 4617: new CUBO_HOME, fresh Harbor Shop repo, demo agent as every harness.
source ~/.nvm/nvm.sh; nvm use >/dev/null 2>&1
PIDS=$(lsof -ti tcp:4617 2>/dev/null); [ -n "$PIDS" ] && kill $PIDS; sleep 1
node -e "require('fs').rmSync('/tmp/demo',{recursive:true,force:true})"
mkdir -p /tmp/demo/harbor-shop && cd /tmp/demo/harbor-shop && git init -q -b main
printf '# Harbor Shop\nA small online shop: catalogue, cart and checkout.\n' > README.md
mkdir -p src && printf 'export const cart: { sku: string; price: number }[] = [];\n' > src/cart.ts
git add -A && git -c user.name=Demo -c user.email=demo@example.com commit -qm "Initial shop"
export CUBO_HOME=$(mktemp -d /tmp/cubo-demo-home.XXXX); echo $CUBO_HOME > /tmp/cubo-demo-home.txt
export CUBO_PORT=4617 DEMO_SCRIPT=/tmp/demo-scripts/demo-script.json
cd "${CUBO_REPO:?set CUBO_REPO to the cubo checkout}/packages/core-api"
nohup npm start -- --no-open > /tmp/cubo-demo.log 2>&1 &
sleep 7
cd /tmp/demo-scripts && node setup1.mjs >/dev/null && node setup2.mjs $1 >/dev/null
echo ready
