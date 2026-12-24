#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
lib=${CACHE_LIB_DIR:-../../../Old-School-RuneScape-Cache-Tools/lib}
source_dir=${CACHE_DIR:-../../.cache-render/openrs2/2437/cache}
mkdir -p out
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
# The cache library opens random access files in read/write mode.
cp -r --reflink=auto "$source_dir" "$temp/cache"
node nativeprobe/tools/model-ids.mjs "$source_dir" "$temp/models"
javac --release 11 -proc:none -cp "$lib/*" -d "$temp" nativeprobe/CacheSource.java nativeprobe/tools/CachePack.java
java -cp "$temp:$lib/*" CachePack "$temp/cache" "$temp/region.pack" "$temp/models"
mv "$temp/region.pack" out/region.pack
