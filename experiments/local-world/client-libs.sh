#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
repo=${1:-../../../runelite-repository2}
# The native probe still targets revision 241. Keep its classpath separate.
dest=out
version=1.13.1
http=1.2.25
if [[ ${2:-} == desktop ]]; then
    dest=out/desktop
    version=1.13.10
    http=1.2.28
fi
mkdir -p "$dest"
cp "$repo"/{jopt-simple-5.0.1,lwjgl-3.3.2,lwjgl-opengl-3.3.2,rlawt-1.8,commons-lang3-3.7,commons-text-1.2,gson-2.8.5,okhttp-3.14.9,okio-1.17.2,http-api-$http,json-20090211,client-$version,runelite-api-$version-runtime,injected-client-$version,guava-23.2-jre,slf4j-api-1.7.25,javax.inject-1,guice-4.1.0-no_aop}.jar "$dest/"
if [[ $dest == out ]]; then
    (cd out && printf '%s\n' *.jar | grep -vE '^(native|bridge)\.jar$' > jars.txt)
fi
# The native JVM uses platform-specific LWJGL JARs instead.
if [[ ${FORTIS_NATIVE_ONLY:-0} == 1 ]]; then exit 0; fi
for lib in liblwjgl liblwjgl_opengl libgl3 librlawt libX11; do
    if [[ ! -s out/wasm/$lib.so ]]; then
        bash nativeprobe/gpu-libs.sh "$repo"
        break
    fi
done
