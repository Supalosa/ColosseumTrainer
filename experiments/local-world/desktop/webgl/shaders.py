"""Bundle the exact GLSL sources and license notices from the pinned plugin."""
import json
from zipfile import ZipFile

with ZipFile("out/desktop/client-1.13.10.jar") as jar:
    print(json.dumps({
        name: jar.read(f"net/runelite/client/plugins/gpu/{name}.glsl").decode()
        for name in ("vert", "frag", "hsl_to_rgb", "colorblind")
    }))
