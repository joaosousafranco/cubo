#!/bin/zsh
# zsh docs/videos/start-office.sh <en|pt> [empty|review|attention]
# A fresh throwaway office for recording, on port 4617: a new CUBO_HOME in a temporary folder, the Harbor Shop sample
# repository, the demo ACP agent (no model, no credentials) as every harness. It never touches ~/.cubo.
#   empty      a floor with departments and nobody hired
#   review     the discount-code task finished, its packet waiting at the review desk
#   attention  one approval waiting and one packet to review
# DEMO_DIR (a private folder) is taken from the environment, else made with mktemp -d (mode 0700).
set -e
LANGUAGE=${1:?usage: start-office.sh <en|pt> [empty|review|attention]}
MODE=${2:-}
HERE=${0:A:h}
export CUBO_REPO=${HERE:h:h}
# DEMO_DIR comes from the caller (make.sh makes one private folder per run); alone, a new private one is made.
DEMO_DIR=${DEMO_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/cubo-demo.XXXXXX")}
export DEMO_DIR
source ~/.nvm/nvm.sh; (cd "$CUBO_REPO" && nvm use >/dev/null 2>&1) || true
mkdir -p "$DEMO_DIR/scripts" "$DEMO_DIR/bin" "$DEMO_DIR/takes"
cp "$CUBO_REPO"/docs/marketing/videos/recording/*.{mjs,sh} "$DEMO_DIR/scripts/"
[ -e "$DEMO_DIR/scripts/node_modules" ] || ln -s "$CUBO_REPO/node_modules" "$DEMO_DIR/scripts/node_modules"
ln -sf "$(which node)" "$DEMO_DIR/bin/node"   # a path without a user name for the Harnesses page
if [ "$LANGUAGE" = pt ]; then   # the tasks prep.mjs gives are the ones the Portuguese demo script answers to
  sed -i '' -e "s|Let customers apply a discount code at checkout|Permitir que os clientes apliquem um código de desconto no checkout|" \
    -e "s|includes('shipping')|includes('portes')|" \
    -e "s|Show how much more to spend for free shipping on the cart page|Mostrar quanto falta gastar para ter portes grátis na página do carrinho|" "$DEMO_DIR/scripts/prep.mjs"
fi
(cd "$DEMO_DIR/scripts" && node gen-script.mjs && { [ "$LANGUAGE" = pt ] && node "$HERE/lib/translate-script.mjs" "$DEMO_DIR/scripts/demo-script.json" || true; } \
  && node make-agent.mjs "$CUBO_REPO/packages/core-api/test/fixtures/fake-acp-agent.mts" >/dev/null)
(cd "$DEMO_DIR/scripts" && zsh reset.sh $([ "$MODE" = empty ] && echo empty))
case "$MODE" in review|attention) (cd "$DEMO_DIR/scripts" && node prep.mjs "$MODE") ;; esac
echo "DEMO_DIR=$DEMO_DIR"
