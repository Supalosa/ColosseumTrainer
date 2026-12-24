#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
classes=$(mktemp -d)
mkdir "$classes/bin"
trap 'rm -rf "$classes"' EXIT
javac --release 11 -proc:none -cp 'out/*:out/desktop/*' -d "$classes/bin" desktop/*.java
jar cf "$classes/start.jar" -C "$classes/bin" .
mv "$classes/start.jar" out/desktop/
(cd out && printf '%s\n' desktop/*.jar > desktop/jars.txt)
(cd out && node ../desktop/manifest.cjs)
cp desktop/assets.mjs out/desktop/
cp desktop/desktop.html out/
