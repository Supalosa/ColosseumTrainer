"""Build local JS5 responses from an OpenRS2 disk store without changing it."""
import bz2
import gzip
import os
import struct
import zlib
from pathlib import Path

cache = Path(os.environ.get('DESKTOP_CACHE', '../../../osrs-sdk/.cache-render/openrs2/2671/cache'))
data = (cache / 'main_file_cache.dat2').read_bytes()
out = Path('out/desktop')
toc = bytearray()


def number(b):
    return int.from_bytes(b, 'big')


def groups(a):
    index = cache / f'main_file_cache.idx{a}'
    if not index.exists():
        return
    for group, (size, sector) in enumerate(struct.iter_unpack('3s3s', index.read_bytes())):
        size, sector = number(size), number(sector)
        if not size:
            continue
        body = bytearray()
        width = 4 if group > 65535 else 2
        part = 0
        while len(body) < size:
            block = data[sector * 520:(sector + 1) * 520]
            if (not sector or number(block[:width]) != group or
                    number(block[width:width+2]) != part or block[width+5] != a):
                raise ValueError(f'Bad sector for {a}:{group}')
            sector = number(block[width+2:width+5])
            body.extend(block[width+6:])
            part += 1
        # Exclude the disk store's trailing version bytes.
        yield group, body[:number(body[1:5]) + (9 if body[0] else 5)]


def add(stream, archive, group, body):
    start = stream.tell()
    stream.write(struct.pack('>BH', archive, group))
    stream.write(body[:509])
    for off in range(509, len(body), 511):
        stream.write(b'\xff')
        stream.write(body[off:off+511])
    toc.extend(struct.pack('>III', archive << 16 | group, start, stream.tell()-start))


refs = list(groups(255))
master = bytearray((max(a for a, _ in refs)+1)*8)
with (out / 'cache.pack.tmp').open('wb') as stream:
    for a, ref in refs:
        if ref[0] == 1:
            raw = bz2.decompress(b'BZh1'+ref[9:])
        elif ref[0] == 2:
            raw = gzip.decompress(ref[9:])
        else:
            raw = ref[5:]
        struct.pack_into('>II', master, a*8, zlib.crc32(ref), number(raw[1:5]) if raw[0]>=6 else 0)
        add(stream, 255, a, ref)
        for group, body in groups(a):
            add(stream, a, group, body)
    add(stream, 255, 255, struct.pack('>BI', 0, len(master))+master)
(out / 'cache.idx.tmp').write_bytes(toc)
for name in ('cache.pack', 'cache.idx'):
    (out / (name + '.tmp')).replace(out / name)
print(len(toc)//12, 'local cache responses')
