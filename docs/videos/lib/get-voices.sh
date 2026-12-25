#!/bin/zsh
# zsh docs/videos/lib/get-voices.sh
# Downloads the two voices of the docs videos from the Piper voices repository (https://huggingface.co/rhasspy/piper-voices)
# into $CUBO_VOICES (default ~/.cache/cubo-docs-voices/voices), at a fixed commit, and checks each file's SHA-256: a file
# that does not match is deleted and the script fails. Needs curl. Licences: docs/videos/README.md (Voice-over).
set -euo pipefail
DIR=${CUBO_VOICES:-$HOME/.cache/cubo-docs-voices/voices}
# To change a voice or move to a newer commit, see README.md (Voice-over: update the voices).
REVISION=6f75de497640247e030d7607ac2a5fe335b6f8e9
BASE=https://huggingface.co/rhasspy/piper-voices/resolve/$REVISION
mkdir -p "$DIR"
sha256() { { command -v sha256sum >/dev/null && sha256sum "$1" || shasum -a 256 "$1"; } | cut -d' ' -f1; }
fetch() { # <path in the repository, percent-encoded> <local file name> <sha256>
  local file="$DIR/$2" part
  [ -f "$file" ] && [ "$(sha256 "$file")" = "$3" ] && return 0
  part=$(mktemp "$DIR/.download.XXXXXX")
  if ! curl -fsSL --proto '=https' --proto-redir '=https' -o "$part" "$BASE/$1"; then
    rm -f "$part"; echo "Download failed: $2" >&2; return 1
  fi
  if [ "$(sha256 "$part")" != "$3" ]; then
    rm -f "$part"; echo "SHA-256 mismatch for $2 (expected $3): not installed" >&2; return 1
  fi
  mv -f "$part" "$file"
}
fetch en/en_GB/cori/high/en_GB-cori-high.onnx en_GB-cori-high.onnx 470b4dd634c98f8a4850d7626ffc3dfc90774628eeef6605a6dd8f88f30a5903
fetch en/en_GB/cori/high/en_GB-cori-high.onnx.json en_GB-cori-high.onnx.json 9e7fb5b5671612c22f3c81cbe46c1ae87b031a4632bcb509e499dad6f1e2adec
fetch pt/pt_PT/tug%C3%A3o/medium/pt_PT-tug%C3%A3o-medium.onnx "pt_PT-tugão-medium.onnx" f90d87efaa88ba0d24018f7e74a0ea3feeddeb407bf46332322a3824e9451219
fetch pt/pt_PT/tug%C3%A3o/medium/pt_PT-tug%C3%A3o-medium.onnx.json "pt_PT-tugão-medium.onnx.json" 511b014b3baeeb7dabc0c96b35ebdc1a039e9436f6912ec94cd85e6a7a6a533e
