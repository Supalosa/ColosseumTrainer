#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
repo=${1:-../../../runelite-repository2}
bash client-libs.sh "$repo"
cp arena.js out/
node build-worker.cjs
node --require ../../../osrs-sdk/node_modules/tsx/dist/cjs/index.cjs export-player.ts
bash nativeprobe/prepare-cache.sh
bash nativeprobe/compile.sh
