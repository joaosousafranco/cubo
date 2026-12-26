#!/bin/zsh
# CUBO_REPO=<checkout> DEMO_DIR=<private folder> zsh reset.sh [empty|shop] [en|pt]
# shop: no floor yet, only a plain folder (not git) for a small shop's marketing, to be added on screen (the docs overview video)
# Fresh demo office on port 4617: new CUBO_HOME, fresh Harbor Shop repo, demo agent as every harness.
# Everything lives in DEMO_DIR, a private folder (mode 0700) made once with:  export DEMO_DIR=$(mktemp -d /tmp/cubo-demo.XXXXXX)
# so no other user of the computer can read the office's key from the log or plant files the scripts run.
set -e
umask 077
: "${DEMO_DIR:?set DEMO_DIR to a private folder: export DEMO_DIR=\$(mktemp -d /tmp/cubo-demo.XXXXXX)}"
[ -d "$DEMO_DIR" ] && [ -O "$DEMO_DIR" ] || { echo "DEMO_DIR must be a folder you own" >&2; exit 1; }
chmod 700 "$DEMO_DIR"
source ~/.nvm/nvm.sh; (cd "${CUBO_REPO:?}" && nvm use >/dev/null 2>&1) || true
PIDS=$(lsof -ti tcp:4617 -sTCP:LISTEN 2>/dev/null || true); [ -n "$PIDS" ] && kill $PIDS; sleep 1
node -e "require('fs').rmSync(process.argv[1],{recursive:true,force:true})" "$DEMO_DIR/demo"
if [ "$1" = shop ]; then
  mkdir -p "$DEMO_DIR/demo/harbor-shop-marketing" && cd "$DEMO_DIR/demo/harbor-shop-marketing"
  if [ "$2" = pt ]; then
    printf '# Harbor Shop\nUma pequena loja online de artigos para o mar. Vende a clientes em Portugal e promove-se com publicações, correio eletrónico e uma campanha por estação. A campanha de primavera começa em abril.\n' > README.md
  else
    printf '# Harbor Shop\nA small online shop for sea gear. It sells to customers in the UK and promotes itself with posts, email and one campaign each season. The spring sale starts in April.\n' > README.md
  fi
  mkdir -p messages
else
mkdir -p "$DEMO_DIR/demo/harbor-shop" && cd "$DEMO_DIR/demo/harbor-shop" && git init -q -b main
printf '# Harbor Shop\nA small online shop: catalogue, cart and checkout.\n' > README.md
mkdir -p src && printf 'export const cart: { sku: string; price: number }[] = [];\n' > src/cart.ts
git add -A && git -c user.name=Demo -c user.email=demo@example.com commit -qm "Initial shop"
fi
export CUBO_HOME=$(mktemp -d "$DEMO_DIR/home.XXXX")
touch "$CUBO_HOME/.cubo-test-home"   # DEMO_DIR may be outside the system temp folder; the marker says this is a test home
node "${CUBO_REPO:?set CUBO_REPO to the cubo checkout}/scripts/lib/fake-office-home.mjs" seed "$CUBO_HOME"   # the fake agent is the office harness before any floor opens (the setup scripts then switch to the demo agents)
export CUBO_PORT=4617 DEMO_SCRIPT="$DEMO_DIR/scripts/demo-script.json"
cd "${CUBO_REPO:?set CUBO_REPO to the cubo checkout}/packages/core-api"
# In shop mode the office's home folder is the demo folder, so the Add a floor dialog opens on it and shows nothing of the real one.
OFFICE_HOME=${HOME}; [ "$1" = shop ] && OFFICE_HOME="$DEMO_DIR/demo"
HOME="$OFFICE_HOME" nohup npm start -- --no-open > "$DEMO_DIR/demo.log" 2>&1 &
sleep 12
cd "$DEMO_DIR/scripts"
if [ "$1" = shop ]; then DEMO_NO_FLOOR=1 node setup1.mjs >/dev/null; else node setup1.mjs >/dev/null && node setup2.mjs $1 >/dev/null; fi
echo ready
