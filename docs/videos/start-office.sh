#!/bin/zsh
# zsh docs/videos/start-office.sh <en|pt> [empty|review|attention|shop]
# A fresh throwaway office for recording, on port 4617: a new CUBO_HOME in a temporary folder, the Harbor Shop sample
# repository, the demo ACP agent (no model, no credentials) as every harness. It never touches ~/.cubo.
#   empty      a floor with departments and nobody hired
#   review     the discount-code task finished, its packet waiting at the review desk
#   attention  one approval waiting and one packet to review
#   shop       no floor yet: a plain folder for a shop's marketing (not git) to add as a floor on screen (the overview video)
# DEMO_DIR (a private folder) is taken from the environment, else made with mktemp -d (mode 0700).
set -e
LANGUAGE=${1:?usage: start-office.sh <en|pt> [empty|review|attention|shop]}
MODE=${2:-}
HERE=${0:A:h}
export CUBO_REPO=${HERE:h:h}
# DEMO_DIR comes from the caller (make.sh makes one private folder per run); alone, a new private one is made.
DEMO_DIR=${DEMO_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/cubo-demo.XXXXXX")}
export DEMO_DIR
# Under the Node of .nvmrc when nvm is there (run in this shell, not a subshell, so the PATH it sets reaches the office).
if [ -s ~/.nvm/nvm.sh ]; then source ~/.nvm/nvm.sh; { cd "$CUBO_REPO" && nvm use >/dev/null 2>&1; cd - >/dev/null; } || true; fi
mkdir -p "$DEMO_DIR/scripts" "$DEMO_DIR/bin" "$DEMO_DIR/takes"
cp "$CUBO_REPO"/docs/marketing/videos/recording/*.{mjs,sh} "$DEMO_DIR/scripts/"
[ -e "$DEMO_DIR/scripts/node_modules" ] || ln -s "$CUBO_REPO/node_modules" "$DEMO_DIR/scripts/node_modules"
ln -sf "$(which node)" "$DEMO_DIR/bin/node"   # a path without a user name for the Harnesses page
if [ "$LANGUAGE" = pt ]; then   # the tasks prep.mjs gives are the ones the Portuguese demo script answers to
  sed -i.bak -e "s|Let customers apply a discount code at checkout|Permitir que os clientes apliquem um código de desconto no checkout|" \
    -e "s|includes('shipping')|includes('portes')|" \
    -e "s|Show how much more to spend for free shipping on the cart page|Mostrar quanto falta gastar para ter portes grátis na página do carrinho|" "$DEMO_DIR/scripts/prep.mjs"   # -i.bak works the same with GNU and BSD sed
  rm -f "$DEMO_DIR/scripts/prep.mjs.bak"
fi
(cd "$DEMO_DIR/scripts" && node gen-script.mjs && { [ "$LANGUAGE" = pt ] && node "$HERE/lib/translate-script.mjs" "$DEMO_DIR/scripts/demo-script.json" || true; } \
  && node make-agent.mjs "$CUBO_REPO/packages/core-api/test/fixtures/fake-acp-agent.mts" >/dev/null)
(cd "$DEMO_DIR/scripts" && case "$MODE" in empty) zsh reset.sh empty ;; shop) zsh reset.sh shop $LANGUAGE ;; *) zsh reset.sh ;; esac)
case "$MODE" in review|attention) (cd "$DEMO_DIR/scripts" && node prep.mjs "$MODE") ;; esac
# The office's PID, for make.sh to stop it at the end: only the process that listens on the port, never a client of it.
lsof -ti tcp:4617 -sTCP:LISTEN > "$DEMO_DIR/office.pid" 2>/dev/null || true
echo "DEMO_DIR=$DEMO_DIR"
