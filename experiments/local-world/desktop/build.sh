#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
repo=${1:-../../../runelite-repository2}
bash client-libs.sh "$repo"
mkdir -p out/desktop
python3 desktop/pack.py
cp "$repo"/{aopalliance-1.0,discord-1.4,flatlaf-3.2.5-rl4,jna-5.9.0,jna-platform-5.9.0,jsr305-3.0.2,logback-core-1.2.9,logback-classic-1.2.9,lwjgl-opencl-3.3.2,protobuf-javalite-3.21.12}.jar out/desktop/
cp arena.js out/
node build-worker.cjs
bash desktop/compile.sh
