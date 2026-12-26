#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
classes=$(mktemp -d)
mkdir "$classes/bin"
trap 'rm -rf "$classes"' EXIT
# Revision 243 declares both static void at(byte) and abstract int at(byte).
# javac cannot distinguish them. Use a compile-only superclass for both local sockets.
# The signature stub stays outside the packaged classes and runtime classpath.
echo 'public abstract class vo {}' > "$classes/vo.java"
javac --release 11 -d "$classes" "$classes/vo.java"
javac --release 11 -proc:none -cp "$classes:out/desktop/*" -d "$classes/bin" desktop/*.java
# Avoid scanning the entire CheerpJ classpath on each page load.
java -cp 'out/desktop/*' desktop/tools/PluginIndex.java out/desktop/client-1.13.10.jar out/desktop/plugins.json > "$classes/bin/builtin-plugins.txt"
test -s "$classes/bin/builtin-plugins.txt"
cp desktop/lite-plugins.txt "$classes/bin/"
mkdir -p "$classes/bin/META-INF/services"
echo BrowserAudio > "$classes/bin/META-INF/services/javax.sound.sampled.spi.MixerProvider"
mesh=$(bash desktop/webgl/mesh.sh "$classes/mesh.wasm")
../../../osrs-sdk/node_modules/.bin/esbuild desktop/webgl/renderer.ts --bundle \
    --format=esm --target=es2020 --legal-comments=inline --outfile=out/desktop/webgl.mjs \
    --define:MODEL_WASM="\"$mesh\"" --define:RUNE_SHADERS="$(python3 desktop/webgl/shaders.py)"
jar cf "$classes/start.jar" -C "$classes/bin" .
mv "$classes/start.jar" out/desktop/
(cd out && printf '%s\n' desktop/*.jar > desktop/jars.txt)
(cd out && node ../desktop/manifest.cjs)
cp desktop/frames.mjs desktop/preset.mjs desktop/setup.css desktop/setup.mjs desktop/profile.mjs desktop/wasmgc.mjs desktop/audio.mjs desktop/assets.mjs desktop/keybinds.mjs desktop/camera.mjs out/desktop/
# Use the same tab art as SettingsControls in the JS trainer.
mkdir -p out/desktop/tabs out/desktop/layouts out/desktop/xp
cp desktop/xp/*.png out/desktop/xp/
cp desktop/layouts/*.png out/desktop/layouts/
cp ../../../osrs-sdk/src/assets/images/controlTabs/{inventory,spellbook,equipment,prayer,style}.png out/desktop/tabs/
cp desktop/desktop.html out/
