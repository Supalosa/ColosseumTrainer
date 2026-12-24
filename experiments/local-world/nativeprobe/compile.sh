#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
classes=$(mktemp -d)
trap 'rm -rf "$classes"' EXIT
javac --release 11 -proc:none -cp 'out/*' -d "$classes" Bridge.java Sidebar.java PluginHost.java GpuSession.java nativeprobe/*.java
jar cf out/native.jar -C "$classes" .
cp nativeprobe/native.html out/
cp nativeprobe/native.html out/index.html
