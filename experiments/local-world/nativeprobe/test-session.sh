#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
classes=$(mktemp -d)
trap 'rm -rf "$classes"' EXIT
javac --release 11 -proc:none -cp 'out/native.jar:out/*' -d "$classes" nativeprobe/tools/SessionCheck.java
node nativeprobe/tools/tick-fixture.cjs | java -Djava.awt.headless=true -cp "$classes:out/native.jar:out/*" SessionCheck
