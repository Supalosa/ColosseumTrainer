#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
classes=$(mktemp -d)
trap 'rm -rf "$classes"' EXIT
javac --release 11 -proc:none -cp 'out/native.jar:out/*' -d "$classes" nativeprobe/tools/LifecycleCheck.java
java -Djava.awt.headless=true -cp "$classes:out/native.jar:out/*" lab.LifecycleCheck
