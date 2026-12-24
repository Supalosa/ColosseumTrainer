#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -s out/desktop/cache.pack || ! -s out/server.js || ! -s out/desktop/start.jar ]]; then
    FORTIS_NATIVE_ONLY=1 bash desktop/build.sh "${RUNELITE_REPO:-../../../runelite-repository2}"
else
    bash desktop/compile.sh
fi
javac --release 11 -proc:none -cp 'out/*:out/desktop/*' -d out/native native/NativeLauncher.java
