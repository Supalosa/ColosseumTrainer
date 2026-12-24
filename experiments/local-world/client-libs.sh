#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
repo=${1:-../../../runelite-repository2}
mkdir -p out
cp "$repo"/{jopt-simple-5.0.1,lwjgl-3.3.2,lwjgl-opengl-3.3.2,rlawt-1.8,commons-lang3-3.7,commons-text-1.2,gson-2.8.5,okhttp-3.14.9,okio-1.17.2,http-api-1.2.25,json-20090211,client-1.13.1,runelite-api-1.13.1-runtime,injected-client-1.13.1,guava-23.2-jre,slf4j-api-1.7.25,javax.inject-1,guice-4.1.0-no_aop}.jar out/
(cd out && printf '%s\n' *.jar | grep -vE '^(native|bridge)\.jar$' > jars.txt)
# The native JVM uses platform-specific LWJGL JARs instead.
if [[ ${FORTIS_NATIVE_ONLY:-0} == 1 ]]; then exit 0; fi
for lib in liblwjgl liblwjgl_opengl libgl3 librlawt libX11; do
    if [[ ! -s out/wasm/$lib.so ]]; then
        bash nativeprobe/gpu-libs.sh "$repo"
        break
    fi
done
