#!/bin/zsh
# CUBO_REPO=<checkout> DEMO_DIR=<private folder> zsh reset-series.sh
# Fresh demo office on port 4617 (new temporary CUBO_HOME, never ~/.cubo): the demo ACP agent as every harness, a git floor
# "Launch" for the marketing team and a floor "Fit-out" that is a plain folder (no git) of documents.
set -e
umask 077
: "${DEMO_DIR:?set DEMO_DIR to a private folder: export DEMO_DIR=\$(mktemp -d /tmp/cubo-demo.XXXXXX)}"
[ -d "$DEMO_DIR" ] && [ -O "$DEMO_DIR" ] || { echo "DEMO_DIR must be a folder you own" >&2; exit 1; }
source ~/.nvm/nvm.sh; (cd "${CUBO_REPO:?}" && nvm use >/dev/null 2>&1) || true
PIDS=$(lsof -ti tcp:4617 2>/dev/null || true); [ -n "$PIDS" ] && kill $PIDS; sleep 1
node -e "require('fs').rmSync(process.argv[1],{recursive:true,force:true})" "$DEMO_DIR/demo"
mkdir -p "$DEMO_DIR/demo/launch" && cd "$DEMO_DIR/demo/launch" && git init -q -b main
mkdir -p docs && printf '# Launch\nThe strategy and the posts for the launch.\n' > README.md && printf '# Strategy\nTwo short posts a week; answer every comment within a day.\n' > docs/STRATEGY.md
git add -A && git -c user.name=Demo -c user.email=demo@example.com commit -qm "Start the launch folder"
mkdir -p "$DEMO_DIR/demo/fit-out" && cd "$DEMO_DIR/demo/fit-out"   # no git here, on purpose
printf '# Proposal: Harbor Café fit-out\n\n## Scope\nNew counter, seating for 24, signage.\n\n## Pricing\n\nTo be written.\n\n## Timeline\nSix weeks from signing.\n' > proposal.md
printf '# Fit-out contract\n\nParties: Harbor Café and Northline Interiors.\n\nStart: 2027-01-01\nEnd: 2027-03-15\n\nPayment: 30%% on signing, 70%% on handover.\n' > contract.md
printf 'Colour palette: warm white, harbour blue, oak.\n' > notes.txt
export CUBO_HOME=$(mktemp -d "$DEMO_DIR/home.XXXX")
touch "$CUBO_HOME/.cubo-test-home"   # DEMO_DIR may be outside the system temp folder; the marker says this is a test home
node "${CUBO_REPO:?set CUBO_REPO to the cubo checkout}/scripts/lib/fake-office-home.mjs" seed "$CUBO_HOME"   # the fake agent is the office harness before any floor opens (the setup scripts then switch to the demo agents)
export CUBO_PORT=4617 DEMO_SCRIPT="$DEMO_DIR/scripts/demo-script.json"
cd "${CUBO_REPO:?set CUBO_REPO to the cubo checkout}/packages/core-api"
nohup npm start -- --no-open > "$DEMO_DIR/demo.log" 2>&1 &
sleep 12
cd "$DEMO_DIR/scripts" && node setup-series.mjs >/dev/null && node series-script.mjs
echo ready
