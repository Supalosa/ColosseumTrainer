// The display canvas is a sibling of CheerpJ's surface. Pointer events still
// reach the real game canvas, including the client's menu and click tests.
export async function createRenderer(initial) {
  const select = document.createElement('select')
  select.setAttribute('aria-label', 'Active wave renderer')
  for (const [mode, name] of Object.entries({
    stock: 'RuneLite',
    empty: 'No draw',
    transfer: 'Transfer only',
    webgl: 'WebGL preview',
  }))
    select.add(new Option(name, mode))
  select.value = initial
  const counter = document.createElement('span')
  counter.title = 'Animation frames with a fresh WebGL draw, per second'
  document.querySelector('header').prepend(select, counter)
  // Multiple Java draws can land in a single browser animation frame.
  let pending,
    since = 0,
    draws = 0
  function refresh(now) {
    pending = undefined
    if (!since) {
      since = now
      return
    }
    draws++
    if (now - since >= 2000) {
      counter.textContent = Math.round((draws * 1000) / (now - since)) + ' browser FPS'
      since = now
      draws = 0
    }
  }
  const canvas = document.createElement('canvas')
  canvas.id = 'fortis-webgl'
  canvas.hidden = true
  // CheerpJ 5.1 puts the AWT input canvas and its pointer-transparent GL
  // surface in the same window. Share their parent so stretched mode,
  // scrolling, X11 window moves and DPI changes apply to all three.
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1'
  const screen = document.querySelector('#screen')
  function attach() {
    const original = screen.querySelector('canvas.cjSwapped + canvas:not(#fortis-webgl)')
    if (!original) throw Error('Unable to locate the RuneLite OpenGL canvas')
    original.parentElement.append(canvas)
  }
  const response = await fetch('scene.bin')
  if (!response.ok) throw Error('Missing scene.bin. Run node export-scene.cjs')
  const render = buildRenderer(canvas, new DataView(await response.arrayBuffer()))
  return {
    mode: () => select.value,
    update(status) {
      const active = status.includes('phase=active')
      select.disabled = active || status.includes('phase=countdown')
      if (!active && !canvas.hidden) {
        canvas.hidden = true
        cancelAnimationFrame(pending)
        pending = undefined
        since = draws = 0
        counter.textContent = ''
      }
    },
    submit(lib, camera, positions, faces, used, alpha, pixels, w, h, color, ground) {
      if (select.value !== 'webgl') return
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      if (pending === undefined) pending = requestAnimationFrame(refresh)
      if (!canvas.isConnected) attach()
      if (canvas.hidden) canvas.hidden = false
      render(camera, positions, faces, used, alpha, pixels, w, h, color, ground)
    },
  }
}

function program(gl, vert, frag) {
  const p = gl.createProgram()
  for (const [stage, source] of [
    [gl.VERTEX_SHADER, vert],
    [gl.FRAGMENT_SHADER, frag],
  ]) {
    const shader = gl.createShader(stage)
    gl.shaderSource(shader, '#version 300 es\nprecision highp float;\n' + source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(p, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
  return p
}

// A packed HSL index per corner. Bake the palette into RGB bytes once.
function palette(brightness) {
  const table = new Uint32Array(65536)
  for (let i = 0; i < table.length; i++) {
    const hue = ((i >> 10) + 0.5) / 64,
      s = (((i >> 7) & 7) + 0.5) / 8,
      l = (i & 127) / 128
    const channel = (n) => {
      const k = (n + hue * 12) % 12
      const value = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
      return Math.round(255 * Math.pow(value, brightness))
    }
    table[i] = channel(0) | (channel(8) << 8) | (channel(4) << 16)
  }
  return table
}

function tintHsl(hsl, tint) {
  const amount = tint >> 24
  const mix = (v, target) => (target === 255 ? v : v + (((target - v) * amount) >> 7))
  return (
    (mix(hsl >> 10, (tint >> 16) & 255) << 10) |
    (mix((hsl >> 7) & 7, (tint >> 8) & 255) << 7) |
    mix(hsl & 127, tint & 255)
  )
}

export function buildRenderer(canvas, data) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false })
  if (!gl) throw Error('WebGL 2 required')
  const scene = program(
    gl,
    `
    layout(location=0) in vec3 position;
    layout(location=1) in vec4 rgba;
    uniform vec3 camera, offset;
    uniform vec2 pitch, yaw, scale;
    out vec4 tint;
    void main() {
      vec3 v=position+offset-camera;
      float x=v.x*yaw.x+v.z*yaw.y, z=v.z*yaw.x-v.x*yaw.y;
      float y=v.y*pitch.x-z*pitch.y, depth=v.y*pitch.y+z*pitch.x;
      gl_Position=vec4(x*scale.x,-y*scale.y,depth-100.,depth);
      tint=rgba;
    }`,
    `in vec4 tint; out vec4 result; void main(){result=tint;}`,
  )
  const ui = program(
    gl,
    `
    out vec2 uv;
    void main(){
      vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      uv=vec2(p.x,1.-p.y);
      gl_Position=vec4(p*2.-1.,0.,1.);
    }`,
    `in vec2 uv; uniform sampler2D hud; out vec4 result;
    uniform vec4 overlay;
    void main(){
      vec4 pixel=texture(hud,uv).bgra;
      result=mix(pixel,vec4(overlay.rgb,1.),overlay.a);
    }`,
  )
  const uniforms = Object.fromEntries(
    ['camera', 'offset', 'pitch', 'yaw', 'scale'].map((k) => [k, gl.getUniformLocation(scene, k)]),
  )
  const overlay = gl.getUniformLocation(ui, 'overlay')
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  let textureWidth = 0,
    textureHeight = 0
  function mesh() {
    const vao = gl.createVertexArray(),
      buffer = gl.createBuffer()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.enableVertexAttribArray(0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0)
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 16, 12)
    return { vao, buffer }
  }
  // export-scene.cjs stores east, south, up relative to trainer tile 24,24.
  const arena = mesh(),
    count = ((data.byteLength - 4) / 30) * 3
  if (!Number.isInteger(count / 3) || data.getUint32(0) * 3 > count) throw Error('Invalid arena mesh')
  let solid = count,
    terrain = 0
  const map = new Float32Array(count * 4),
    mapColors = new Uint32Array(map.buffer)
  for (let i = 0; i < count; i++) {
    const j = i % 3,
      p = 4 + 30 * ((i - j) / 3),
      v = p + j * 6
    map[4 * i] = data.getInt16(v)
    map[4 * i + 1] = -data.getInt16(v + 4)
    map[4 * i + 2] = -data.getInt16(v + 2)
    const c = data.getUint32(p + 18 + 4 * j)
    const tag = c >>> 24
    if (tag === 255) terrain = i + 1
    const opacity = tag === 255 ? 255 : 255 - tag
    if (opacity < 255 && solid === count) solid = i
    mapColors[4 * i + 3] = (opacity << 24) | ((c & 255) << 16) | (c & 65280) | ((c >> 16) & 255)
  }
  gl.bufferData(gl.ARRAY_BUFFER, map, gl.STATIC_DRAW)
  // Only keep the terrain prefix on the CPU. The remainder of the arena
  // stays in its static GPU buffer, even when the brightness changes.
  const floor = map.slice(0, terrain * 4)
  const floorColors = new Uint32Array(floor.buffer)
  const baked = floorColors.slice()
  function lightGround(ground, lut) {
    // The mesh origin is the centre of tile (30,36) in region 7216.
    // Use the centroid to choose the tile on shared edges.
    for (let p = 0; p < floor.length; p += 12) {
      const x = Math.floor((floor[p] + floor[p + 4] + floor[p + 8]) / 384 + 30.5)
      const z = Math.floor((floor[p + 2] + floor[p + 6] + floor[p + 10]) / 384 + 36.5)
      if (x < 0 || x >= 64 || z < 0 || z >= 64) continue
      for (let j = p; j < p + 12; j += 4) {
        const dx = floor[j] / 128 + 30.5 - x,
          dz = floor[j + 2] / 128 + 36.5 - z
        if (floor[j + 1] !== 0 || (dx !== 0 && dx !== 1) || (dz !== 0 && dz !== 1)) continue
        const hsl = ground[4 * (z * 64 + x) + dx + 2 * dz]
        floorColors[j + 3] = hsl >= 0 && hsl < 65536 ? 0xff000000 | lut[hsl] : baked[j + 3]
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, arena.buffer)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, floor)
  }
  const actors = mesh()
  const elements = gl.createBuffer()
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements)
  let xyz = new Float32Array(0),
    colors,
    indices,
    depth,
    brightness,
    lut
  const order = []
  return (c, vertices, faces, used, alpha, pixels, w, h, color, ground) => {
    if (brightness !== c[13] || !lut) {
      brightness = c[13]
      lut = palette(brightness || 0.8)
    }
    if (ground && terrain) lightGround(ground, lut)
    if (used * 2 > xyz.length) {
      xyz = new Float32Array(used * 3)
      colors = new Uint32Array(xyz.buffer)
      indices = new Uint32Array(xyz.length / 4)
      depth = new Float32Array(xyz.length / 12)
    }
    // Opaque triangles grow from the front. Keep translucent ones at the
    // back until we know the opaque vertex count, then compact for one upload.
    let tail = xyz.length
    order.length = 0
    const cp = Math.cos(c[3]),
      sp = Math.sin(c[3]),
      cy = Math.cos(c[4]),
      sy = Math.sin(c[4])
    let at = 0,
      base = 0,
      size = 0,
      triangle = 0
    while (at < used) {
      const n = faces[at++],
        f = faces[at++],
        orientation = faces[at++],
        angle = (orientation * Math.PI) / 1024
      const x = faces[at++],
        y = faces[at++],
        z = faces[at++]
      const fade = faces[at++],
        tint = faces[at++]
      const sin = Math.sin(angle),
        cos = Math.cos(angle)
      for (let i = 0; i < f; i++) {
        const last = faces[at + 5 * f + i]
        let trans = alpha[triangle++] & 255
        if (trans === 255 || fade === 255 || last === -2) continue
        if (fade && trans < 253) trans += ((253 - trans) * fade) >> 8
        let dst = trans ? (tail -= 12) : size
        if (!trans) size += 12
        const opacity = (255 - trans) << 24
        for (let k = 0; k < 3; k++) {
          const index = base + faces[at + k * f + i]
          const dx = vertices[index],
            dz = vertices[index + 2 * n]
          xyz[dst++] = x + cos * dx + sin * dz
          xyz[dst++] = y + vertices[index + n]
          xyz[dst++] = z + cos * dz - sin * dx
          const hsl = faces[at + (last === -1 ? 3 : 3 + k) * f + i] & 65535
          colors[dst++] = opacity | lut[tint >= 0x1000000 ? tintHsl(hsl, tint) : hsl]
        }
        if (trans) {
          const x3 = xyz[tail] + xyz[tail + 4] + xyz[tail + 8]
          const y3 = xyz[tail + 1] + xyz[tail + 5] + xyz[tail + 9]
          const z3 = xyz[tail + 2] + xyz[tail + 6] + xyz[tail + 10]
          depth[order.length] = sp * y3 + cp * (cy * z3 - sy * x3)
          order.push(order.length)
        }
      }
      at += 6 * f
      base += 3 * n
    }
    gl.clearColor(0.1, 0.08, 0.07, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.DEPTH_TEST)
    gl.viewport(c[8], h - c[9] - c[11], c[10], c[11])
    gl.useProgram(scene)
    gl.uniform3f(uniforms.camera, c[0], c[1], c[2])
    gl.uniform2f(uniforms.pitch, cp, sp)
    gl.uniform2f(uniforms.yaw, cy, sy)
    gl.uniform2f(uniforms.scale, (2 * c[5]) / c[10], (2 * c[5]) / c[11])
    const east = (1822 - c[6]) * 128 + 64,
      north = (3108 - c[7]) * 128 + 64
    gl.uniform3f(uniforms.offset, east, c[12], north)
    gl.bindVertexArray(arena.vao)
    gl.drawArrays(gl.TRIANGLES, 0, solid)
    gl.uniform3f(uniforms.offset, 0, 0, 0)
    gl.bindVertexArray(actors.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, actors.buffer)
    if (size || order.length) {
      if (order.length) colors.copyWithin(size, tail)
      gl.bufferData(gl.ARRAY_BUFFER, xyz, gl.STREAM_DRAW, 0, size + order.length * 12)
      // The cache has single-sided faces, including the manticore stinger.
      gl.enable(gl.CULL_FACE)
      gl.drawArrays(gl.TRIANGLES, 0, size / 4)
      gl.disable(gl.CULL_FACE)
    }
    // Test against solid geometry without letting a shadow occlude a
    // projectile. Offset coplanar shadows just enough to clear the floor.
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    gl.enable(gl.POLYGON_OFFSET_FILL)
    gl.polygonOffset(-1, -1)
    if (solid < count) {
      gl.uniform3f(uniforms.offset, east, c[12], north)
      gl.bindVertexArray(arena.vao)
      gl.drawArrays(gl.TRIANGLES, solid, count - solid)
    }
    if (order.length) {
      order.sort((a, b) => depth[b] - depth[a])
      let n = 0
      for (const face of order) {
        const v = size / 4 + (order.length - 1 - face) * 3
        indices[n++] = v
        indices[n++] = v + 1
        indices[n++] = v + 2
      }
      gl.uniform3f(uniforms.offset, 0, 0, 0)
      gl.bindVertexArray(actors.vao)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STREAM_DRAW, 0, n)
      gl.enable(gl.CULL_FACE)
      gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, 0)
      gl.disable(gl.CULL_FACE)
    }
    gl.disable(gl.POLYGON_OFFSET_FILL)
    gl.depthMask(true)
    gl.bindVertexArray(null)
    gl.disable(gl.DEPTH_TEST)
    gl.viewport(0, 0, w, h)
    gl.useProgram(ui)
    gl.uniform4f(
      overlay,
      ((color >>> 16) & 255) / 255,
      ((color >>> 8) & 255) / 255,
      (color & 255) / 255,
      (color >>> 24) / 255,
    )
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    if (textureWidth !== w || textureHeight !== h) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      textureWidth = w
      textureHeight = h
    }
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      w,
      h,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(pixels.buffer, pixels.byteOffset, w * h * 4),
    )
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.disable(gl.BLEND)
  }
}

// Store only pixels changed by each plugin pass. Check the old background
// before replaying so transparent overlays cannot smear over moving content.
export function hudCache() {
  const layers = []
  return {
    Java_HudCallbacks_begin(lib, index, pixels, reuse) {
      let layer = layers[index]
      if (!layer || layer.base.length !== pixels.length) {
        layer = layers[index] = {
          base: new Int32Array(pixels.length),
          changed: new Int32Array(pixels.length),
          colors: new Int32Array(pixels.length),
          count: -1,
        }
      }
      const {base, changed, colors, count} = layer
      if (reuse && count >= 0) {
        let i = 0
        while (i < count && pixels[changed[i]] === base[changed[i]]) i++
        if (i === count) {
          for (let j = 0; j < count; j++) pixels[changed[j]] = colors[j]
          return true
        }
      }
      layer.count = -1
      base.set(pixels)
      return false
    },
    Java_HudCallbacks_end(lib, index, pixels) {
      const layer = layers[index]
      const {base, changed, colors} = layer
      let count = 0
      for (let i = 0; i < pixels.length; i++) {
        if (pixels[i] === base[i]) continue
        changed[count] = i
        colors[count++] = pixels[i]
      }
      layer.count = count
    },
  }
}
