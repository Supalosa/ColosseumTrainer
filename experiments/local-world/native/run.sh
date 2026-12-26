#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -s out/desktop/client-1.13.10.jar || ! -s out/desktop/start.jar || native/NativeLauncher.java -nt out/native/NativeLauncher.class ]]; then
    bash native/compile.sh
fi
if command -v wslpath >/dev/null && command -v node.exe >/dev/null; then
    export WSLENV="FORTIS_JAVA:RUNELITE_REPO/p${WSLENV:+:$WSLENV}"
    exec node.exe "$(wslpath -w "$PWD/native/launch.cjs")" "$@"
fi
exec node native/launch.cjs "$@"
