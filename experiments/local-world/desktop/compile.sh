#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
classes=$(mktemp -d)
mkdir "$classes/bin"
trap 'rm -rf "$classes"' EXIT
javac --release 11 -proc:none -cp 'out/*:out/desktop/*' -d "$classes/bin" desktop/*.java
# Avoid scanning the entire CheerpJ classpath on each page load.
java -cp 'out/*:out/desktop/*' desktop/tools/PluginIndex.java out/client-1.13.1.jar > "$classes/bin/builtin-plugins.txt"
test -s "$classes/bin/builtin-plugins.txt"
cp desktop/lite-plugins.txt "$classes/bin/"
jar cf "$classes/start.jar" -C "$classes/bin" .
mv "$classes/start.jar" out/desktop/
(cd out && printf '%s\n' desktop/*.jar > desktop/jars.txt)
(cd out && node ../desktop/manifest.cjs)
cp desktop/assets.mjs desktop/camera.mjs desktop/renderer.mjs out/desktop/
cp desktop/desktop.html out/
