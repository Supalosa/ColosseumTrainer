#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
repo=${1:-../../../runelite-repository2}
bash client-libs.sh "$repo"
mkdir -p out/desktop
python3 desktop/pack.py
cp "$repo"/{aopalliance-1.0,discord-1.4,flatlaf-3.2.5-rl4,jna-5.9.0,jna-platform-5.9.0,jsr305-3.0.2,logback-core-1.2.9,logback-classic-1.2.9,lwjgl-opencl-3.3.2,protobuf-javalite-3.21.12}.jar out/desktop/
classes=$(mktemp -d)
trap 'rm -rf "$classes"' EXIT
javac --release 11 -proc:none -cp 'out/*:out/desktop/*' -d "$classes" desktop/*.java
jar cf out/desktop/start.jar -C "$classes" .
(cd out && printf '%s\n' desktop/*.jar > desktop/jars.txt)
cp desktop/desktop.html out/
