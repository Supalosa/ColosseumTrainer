// Exercise the preview's GPU passes without a JVM or a running server.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')

async function check() {
  const { hudCache } = await import('./renderer.mjs')
  const { Java_HudCallbacks_begin: begin, Java_HudCallbacks_end: end } = hudCache()
  const pixels = Int32Array.of(0, 1, 2, 3)
  assert.equal(begin(null, 0, pixels, true), false)
  pixels.set([-1, 42], 1)
  end(null, 0, pixels)
  pixels.set([7, 1, 2, 8])
  assert.equal(begin(null, 0, pixels, true), true)
  assert.deepEqual([...pixels], [7, -1, 42, 8])
  // A mismatch at the last changed pixel must leave the entire buffer intact.
  pixels.set([7, 1, 5, 8])
  assert.equal(begin(null, 0, pixels, true), false)
  assert.deepEqual([...pixels], [7, 1, 5, 8])
  end(null, 0, pixels)
  assert.equal(begin(null, 1, pixels, true), false)
  assert.equal(begin(null, 0, pixels, false), false)
  assert.equal(begin(null, 0, new Int32Array(5), true), false)

  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  try {
    const page = await browser.newPage()
    const source = fs.readFileSync(__dirname + '/renderer.mjs', 'base64')
    const samples = await page.evaluate(async (url) => {
      const { buildRenderer } = await import(url)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 32
      const draw = buildRenderer(canvas, new DataView(new ArrayBuffer(4)))
      const gl = canvas.getContext('webgl2')
      const camera = [0, 0, 0, 0, 0, 32, 0, 0, 0, 0, 32, 32, 0, 0.8]
      const hud = new Int32Array(32 * 32)
      function sample(models) {
        const faces = [],
          vertices = [],
          alpha = []
        for (const [z, hsl, trans, fade = 0, tint = 0] of models) {
          faces.push(3, 1, 0, 0, 0, z, fade, tint, 0, 1, 2, hsl, 0, -1)
          vertices.push(-80, 80, 0, 60, 60, -60, 0, 0, 0)
          alpha.push(trans)
        }
        draw(camera, vertices, faces, faces.length, new Int8Array(alpha), hud, 32, 32, 0)
        const pixel = new Uint8Array(4)
        gl.readPixels(16, 16, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
        if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL draw failed')
        return Array.from(pixel.slice(0, 3))
      }
      const red = [200, 960, 0],
        blue = [300, 43968, 0]
      const glass = [150, 960, 128],
        far = [300, 43968, 170]
      const values = {
        blank: sample([]),
        red: sample([red]),
        blue: sample([blue]),
        mixed: sample([glass, blue]),
        occluded: sample([far, red]),
        forward: sample([glass, far]),
        reversed: sample([far, glass]),
        hidden: sample([[150, 960, 255]]),
        faded: sample([[150, 960, 0, 255]]),
        tinted: sample([[150, 960, 0, 0, 0x7f2affff]]),
      }
      // The native client has translated each mesh to its charge height.
      // Sample away from the centre so a half-size orb fails this check.
      function charges(first) {
        const faces = [],
          vertices = []
        for (let slot = first; slot < 3; slot++) {
          const height = 352 + 128 * slot
          faces.push(3, 1, 0, 0, 480, 600, 0, 0, 0, 1, 2, [43968, 22464, 960][slot], 0, -1)
          vertices.push(-90, 90, 0, 80 - height, 80 - height, -80 - height, 0, 0, 0)
        }
        draw(camera, vertices, faces, faces.length, [0, 0, 0], hud, 32, 32, 0)
        return [8, 15, 21].map((y) => {
          const pixel = new Uint8Array(4)
          gl.readPixels(18, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
          return Array.from(pixel.slice(0, 3))
        })
      }
      values.charge = charges(0)
      values.volley = charges(1)
      hud.fill(0xff00ff00)
      values.hud = sample([glass, blue])
      // A centred floor triangle viewed from directly overhead. Check that
      // the region origin and corner order land on the expected HSL entries.
      const data = new DataView(new ArrayBuffer(34))
      data.setUint32(0, 1)
      for (const [i, x, z] of [
        [0, -64, -64],
        [1, 64, -64],
        [2, -64, 64],
      ]) {
        data.setInt16(4 + i * 6, x)
        data.setInt16(6 + i * 6, -z)
        data.setUint32(22 + i * 4, 0xff000000)
      }
      const arena = buildRenderer(canvas, data)
      const ground = new Int32Array(64 * 64 * 4).fill(-1)
      ground.fill(960, (36 * 64 + 30) * 4, (36 * 64 + 30) * 4 + 3)
      hud.fill(0)
      arena(
        [64, -128, 64, Math.PI / 2, 0, 32, 1822, 3108, 0, 0, 32, 32, 0, 0.8],
        [],
        [],
        0,
        [],
        hud,
        32,
        32,
        0,
        ground,
      )
      const lit = new Uint8Array(4)
      gl.readPixels(8, 8, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, lit)
      values.ground = Array.from(lit.slice(0, 3))
      return values
    }, 'data:text/javascript;base64,' + source)
    assert.deepEqual(samples.charge[0], samples.blue)
    assert.ok(samples.charge[1][1] > 240)
    assert.deepEqual(samples.charge[2], samples.red)
    assert.deepEqual(samples.volley, [samples.blank, ...samples.charge.slice(1)])
    assert.deepEqual(samples.ground, samples.red)
    assert.deepEqual(samples.occluded, samples.red)
    assert.deepEqual(samples.hidden, samples.blank)
    assert.deepEqual(samples.faded, samples.blank)
    assert.deepEqual(samples.forward, samples.reversed)
    assert.deepEqual(samples.hud, [0, 255, 0])
    assert.ok(samples.red[0] > 240 && samples.blue[2] > 240 && samples.tinted[2] > 220)
    for (let i = 0; i < 3; i++)
      assert.ok(Math.abs(samples.mixed[i] - (samples.red[i] * 127 + samples.blue[i] * 128) / 255) < 2)
    console.log('WebGL transparency, depth, tint, manticore charges and HUD passed')
  } finally {
    await browser.close()
  }
}
check().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
