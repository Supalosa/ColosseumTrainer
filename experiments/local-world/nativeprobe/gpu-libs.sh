#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
base=https://raw.githubusercontent.com/leaningtech/cheerpj-wasm-libs/759c31dd182b4c748be974f4c515ddc22e0e690d
mkdir -p out/wasm
cp "${1:-../../../runelite-repository2}"/logback-{core,classic}-1.2.9.jar out/wasm/
for file in lwjgl-3.3.2/liblwjgl.so lwjgl-3.3.2/liblwjgl_opengl.so gl3/libgl3.so rlawt/librlawt.so x11/libX11.so; do
    curl --retry 2 -fsSL "$base/$file" -o "out/wasm/${file##*/}"
done
