#!/usr/bin/env bash
# Assemble a local Windows build from WSL. Leave the browser output intact.
set -euo pipefail
cd "$(dirname "$0")/.."
node build-worker.cjs
bash native/compile.sh
repo=${RUNELITE_REPO:-../../.cache-render/runelite-repository2}
dest=out/Fortis
mkdir -p "$dest"/{desktop,native,out/{native,desktop}}
cp native/{launch,session}.cjs "$dest/native/"
cp desktop/node-worker.cjs "$dest/desktop/"
cp out/native/NativeLauncher.class "$dest/out/native/"
cp out/server.js arena.js "$dest/out/"
cp out/desktop/{cache.idx,cache.pack,jars.txt} "$dest/out/desktop/"
while IFS= read -r file; do
    cp "out/$file" "$dest/out/desktop/"
done < out/desktop/jars.txt
cp "$repo"/{lwjgl,lwjgl-opengl}-3.3.2-natives-windows.jar "$dest/out/desktop/"
# The development shortcut points back to this WSL checkout and its Node runtime.
printf '@echo off\r\nwsl.exe -d %s --cd "%s" --exec "%s" build-worker.cjs --dev "%%~dp0."\r\nif errorlevel 1 pause\r\n' \
    "$WSL_DISTRO_NAME" "$PWD" "$(command -v node)" > "$dest/Fortis Dev.cmd"
/mnt/c/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe /nologo /target:exe \
    "/out:$(wslpath -w "$PWD/$dest/Fortis.exe")" "$(wslpath -w "$PWD/native/Fortis.cs")"
