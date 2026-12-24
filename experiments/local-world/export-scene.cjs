// Convert the trainer's precompiled region mesh into the local viewport format.
// The bundle already contains the mirrored region, placed objects and lighting.
const fs = require('node:fs')
const path = require('node:path')
const { gunzipSync } = require('node:zlib')
const assert = require('node:assert/strict')

const root = path.resolve(__dirname, '../../public/osrs-assets')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json')))
const scene = manifest.scenes['region:7216']
assert.ok(scene?.mirrorY, 'Expected Colosseum region 7216, mirrored for trainer coordinates')

function readChunks(id) {
  const asset = manifest.assets[id]
  const data = fs.readFileSync(path.join(root, asset.file))
  assert.equal(data.length, asset.bytes)
  assert.equal(data.toString('ascii', 0, 4), 'OSRB')
  assert.equal(data.readUInt32LE(4), data.length - 8)
  const body = data.subarray(8)
  const payload = JSON.parse(body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body)
  assert.equal(payload.version, 2)
  assert.ok(payload.chunks.length)
  return payload.chunks
}

// Each triangle contains three signed short (east, south, height) triples in
// 1/128 tiles, then three packed transparency/RGB words. All fields are big endian.
const stride = 30
function pack(kind, chunks, faint = false) {
  const capacity = chunks.reduce((count, chunk) => count + chunk.indices.length / 3, 0)
  const bytes = Buffer.allocUnsafe(capacity * stride)
  let offset = 0
  for (const { indices, positions, colors, alphas } of chunks) {
    assert.equal(indices.length % 3, 0)
    assert.equal(positions.length, colors.length * 3)
    for (let i = 0; i < indices.length; i += 3) {
      const alpha = alphas[indices[i]] & 255
      if (alpha === 255 || (alpha >= 128) !== faint) continue
      // Fully invisible faces are omitted, leaving 255 as a terrain marker.
      // WebGL can then substitute live tile lighting without touching props.
      const tag = kind === 'terrain' ? 255 : alpha
      for (let j = 0; j < 3; ++j) {
        const vertex = indices[i+j]
        assert.ok(vertex >= 0 && vertex < colors.length)
        const p = 3 * vertex
        // ColosseumScene applies (-6,-3,-7.5). Recenter on trainer tile (24,24).
        const east = Math.round((positions[p] - 30) * 128)
        const south = Math.round((positions[p+2] - 27) * 128)
        // Preserve separation from the compiler's slightly recessed terrain
        // when rounding to integer model units, with the arena floor at zero.
        const height = Math.round((positions[p+1] - 7.5) * 128) + (kind === 'terrain' ? 0 : 1)
        bytes.writeInt16BE(east, offset + j * 6)
        bytes.writeInt16BE(south, offset + j * 6 + 2)
        bytes.writeInt16BE(height, offset + j * 6 + 4)
        bytes.writeUInt32BE(tag * 0x1000000 + (colors[vertex] & 0xffffff), offset + 18 + j * 4)
      }
      offset += stride
    }
  }
  return bytes.subarray(0, offset)
}

// Preserve the old viewport's triangle count. WebGL reads the additional
// low-opacity faces through EOF and uses all eight transparency bits.
const transparent = readChunks(scene.compiledAssets.transparent)
const parts = ['terrain', 'opaque'].map(kind => pack(kind, readChunks(scene.compiledAssets[kind])))
parts.push(pack('transparent', transparent))
const count = parts.reduce((n, part) => n + part.length / stride, 0)
const header = Buffer.alloc(4)
header.writeUInt32BE(count)
parts.push(pack('transparent', transparent, true))
fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true })
fs.writeFileSync(path.join(__dirname, 'out/scene.bin'), Buffer.concat([header, ...parts]))
console.log('Colosseum 7216 (%s), %d triangles', manifest.bundleVersion, count + parts[3].length / stride)
