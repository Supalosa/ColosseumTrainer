"""Build local JS5 responses from an OpenRS2 disk store without changing it."""
import bz2
import gzip
import hashlib
import os
import struct
import zlib
from pathlib import Path

# The supplied disk store is OpenRS2 2807 (revision 243).
cache = Path(os.environ.get('DESKTOP_CACHE', '../../.cache-render/openrs2/2807/cache'))
print('Packing desktop cache from', cache)
data = (cache / 'main_file_cache.dat2').read_bytes()
out = Path('out/desktop')
toc = bytearray()

# Prepopulate the client's disk cache for the archives used at startup.
# Leave maps, models, animations and samples on demand. Validating large
# extra indexes at boot costs more time than it saves on the way into Fortis.
seed_indexes = {a: bytearray() for a in (2, 3, 4, 6, 8, 9, 10, 12, 13, 17, 21, 255)}
seed_data = bytearray(520)  # sector 0 is reserved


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


def versions(ref):
    # The supplied disk store has a 16-bit group footer. This client
    # writes 32 bits. Read the full version from the reference table.
    if ref[0] != 7 or ref[5] not in (4, 5):
        raise ValueError('Unexpected startup archive reference format')
    count = number(ref[6:8])
    # Skip group deltas, CRCs, lengths and optional name hashes.
    offset = 8 + count * (2 + 4 + 8 + (4 if ref[5] & 1 else 0))
    if count >= 32768 or offset + 4 * count > len(ref):
        raise ValueError('Invalid or unsupported startup archive group count')
    result = {}
    group = 0
    for i in range(count):
        delta = number(ref[8+2*i:10+2*i])
        if delta >= 32768:
            raise ValueError('Unexpected wide group delta in startup archive')
        group += delta
        result[group] = ref[offset+4*i:offset+4*i+4]
    return result


def seed_group(archive, group, body):
    # A standard dat2 sector has an 8-byte header and 512 bytes of data.
    # Rebuild the chain since the longer version can require another sector.
    idx = seed_indexes[archive]
    idx.extend(bytes(6 * group - len(idx)))
    idx.extend(len(body).to_bytes(3, 'big'))
    idx.extend((len(seed_data) // 520).to_bytes(3, 'big'))
    for part, start in enumerate(range(0, len(body), 512)):
        link = len(seed_data) // 520 + 1 if start+512 < len(body) else 0
        seed_data.extend(struct.pack('>HH3sB', group, part, link.to_bytes(3, 'big'), archive))
        seed_data.extend(body[start:start+512].ljust(512, b'\0'))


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
        seed_group(255, a, ref)
        revision = versions(raw) if a in seed_indexes else None
        for group, body in groups(a):
            add(stream, a, group, body)
            if revision is not None:
                seed_group(a, group, body + revision[group])
    add(stream, 255, 255, struct.pack('>BI', 0, len(master))+master)
# Reject a mislabeled default store before replacing the working pack.
# Explicit DESKTOP_CACHE builds may use other layouts and load pages on demand.
if 'DESKTOP_CACHE' not in os.environ and hashlib.sha256(toc).hexdigest() != (
        'e2f74506a8928bbf703190c471a5bc17895c8dd3d05554f9862ceb66f7ece918'):
    raise ValueError(f'{cache} does not match the OpenRS2 2807 pack index')
(out / 'cache.idx.tmp').write_bytes(toc)
with (out / 'cache.seed.tmp').open('wb') as seed:
    # A sequence of (file number, length, bytes). 256 denotes dat2.
    for file_id, body in [(256, seed_data), *seed_indexes.items()]:
        seed.write(struct.pack('>HI', file_id, len(body)))
        seed.write(body)
for name in ('cache.pack', 'cache.idx', 'cache.seed'):
    (out / (name + '.tmp')).replace(out / name)
print(len(toc)//12, 'local cache responses')
