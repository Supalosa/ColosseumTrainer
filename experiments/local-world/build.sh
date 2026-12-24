#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
repo=${1:-../../../runelite-repository2}
bash client-libs.sh "$repo"
cp world.js arena.js out/
node build-worker.cjs
node --require ../../../osrs-sdk/node_modules/tsx/dist/cjs/index.cjs export-player.ts
bash nativeprobe/prepare-cache.sh
bash nativeprobe/compile.sh

# Keep the earlier renderer separately available for comparison on request.
if [[ ${BUILD_WEBGL:-0} == 1 ]]; then
    cp webgl.html viewport.js ../../node_modules/three/build/three.module.min.js out/
    node export-scene.cjs
fi
