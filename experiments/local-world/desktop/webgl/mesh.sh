#!/usr/bin/env bash
# Optional, dependency-free model kernel. Keep TypeScript-only builds working.
set -euo pipefail
rustc=$(command -v rustc || echo "$HOME/.cargo/bin/rustc")
if [[ ! -x "$rustc" ]] || ! lib=$("$rustc" --target wasm32-unknown-unknown --print target-libdir 2>/dev/null) || [[ ! -d "$lib" ]]; then
    echo "Using TypeScript model uploader (no Rust wasm32-unknown-unknown target)" >&2
    exit 0
fi
"$rustc" --edition=2021 --target wasm32-unknown-unknown --crate-type=cdylib \
    -Copt-level=3 -Cpanic=abort -Cstrip=symbols "$(dirname "$0")/mesh.rs" -o "$1"
base64 < "$1" | tr -d '\n'
