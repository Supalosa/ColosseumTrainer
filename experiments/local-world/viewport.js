import * as T from './three.module.min.js'
import './arena.js'

async function load(file) {
  const response = await fetch(file)
  if (!response.ok) throw new Error(file + ' failed to load')
  return new DataView(await response.arrayBuffer())
}

// Static region faces have compressed positions and three baked colours.
// Player animations have float positions and a single colour per face.
function geometry(data, offset, region) {
  const count = data.getUint32(offset)
  let p = offset + 4
  const positions = new Float32Array(count * 9)
  const colors = new Float32Array(count * 9)
  const color = new T.Color()
  for (let i = 0; i < count; ++i) {
    for (let j = 0; j < 3; j++) {
      const v = i*9 + j*3
      if (region) {
        positions[v] = data.getInt16(p) / 128
        positions[v+1] = data.getInt16(p+4) / 128
        positions[v+2] = data.getInt16(p+2) / 128
        p += 6
      } else {
        for (let k = 0; k < 3; k++, p+=4) positions[v+k] = data.getFloat32(p)
      }
    }
    for (let j = 0; j < 3; j++) {
      color.setHex(data.getUint32(p)).toArray(colors, i*9+j*3)
      if (region) p += 4
    }
    if (!region) p += 4
  }
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', new T.BufferAttribute(positions, 3))
  mesh.setAttribute('color', new T.BufferAttribute(colors, 3))
  return {mesh, next:p}
}

function sequences(data) {
  let p = 8
  return [0,4].map(header => {
    const frames = []
    let duration = 0
    for (let i = 0; i < data.getUint32(header); ++i) {
      duration += data.getUint32(p)
      const {mesh,next} = geometry(data,p+4,false)
      frames.push({mesh,end:duration})
      p = next
    }
    return time => frames.find(f => time % duration < f.end).mesh
  })
}

export async function viewport(canvas, walk) {
  const renderer = new T.WebGLRenderer({canvas, antialias:false})
  const scene = new T.Scene()
  scene.background = new T.Color(0x171413)
  const camera = new T.PerspectiveCamera(44,1,.15,130)
  const [map, model] = await Promise.all([load('scene.bin'), load('player.bin')])
  const material = new T.MeshBasicMaterial({vertexColors:true, side:T.DoubleSide})
  scene.add(new T.Mesh(geometry(map,0,true).mesh,material))
  const [idle,walking] = sequences(model)
  const player = new T.Mesh(idle(0), material)
  const shadow = new T.Mesh(new T.CircleGeometry(.43,24),
    new T.MeshBasicMaterial({color:0x271b10, transparent:true, opacity:.46}))
  shadow.rotation.x = -Math.PI/2
  const tile = (color) => {
    const mesh = new T.Mesh(new T.RingGeometry(.645,.705,4,1,Math.PI/4),
      new T.MeshBasicMaterial({color, side:T.DoubleSide}))
    mesh.rotation.x = -Math.PI/2
    return mesh
  }
  const current = tile(0x32fce7), target = tile(0xffdf45)
  const bar = document.querySelector('#health')
  const coords = document.querySelector('#coords')
  scene.add(player, shadow, current, target)
  let yaw = -.2, pitch = .69, distance = 21, drag, destination
  let from = new T.Vector3(self.spawn[0],0,self.spawn[1]), to = from.clone(), start = -1000
  let flags = [false,true,true,true,true]
  let dirty = true
  const focus = new T.Vector3()
  const ray = new T.Raycaster()
  const floor = new T.Plane(new T.Vector3(0,1,0),0)
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    renderer.setSize(w,h,false)
    camera.aspect = w/h
    camera.updateProjectionMatrix()
    dirty = true
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
  canvas.oncontextmenu = e => e.preventDefault()
  canvas.onpointerdown = e => {
    if (e.button !== 0) {
      drag = e
      canvas.setPointerCapture(e.pointerId)
      return
    }
    const rect = canvas.getBoundingClientRect()
    ray.setFromCamera({x:2*(e.clientX-rect.left)/rect.width-1,y:1-2*(e.clientY-rect.top)/rect.height},camera)
    const p = ray.ray.intersectPlane(floor,new T.Vector3())
    if (!p) return
    const x = Math.round(p.x), z = Math.round(p.z)
    if (!self.walkable(x,z)) return
    destination = [x,z]
    target.position.set(x,.045,z)
    dirty = true
    walk(destination)
  }
  canvas.onpointermove = e => {
    if (!drag) return
    yaw -= (e.clientX-drag.clientX)*.009
    pitch = T.MathUtils.clamp(pitch+(e.clientY-drag.clientY)*.007,.38,1.48)
    drag = e
    dirty = true
  }
  canvas.onpointerup = canvas.onpointercancel = () => {drag = null}
  canvas.onwheel = e => {
    e.preventDefault()
    distance = T.MathUtils.clamp(distance*Math.exp(e.deltaY*.001),5,43)
    dirty = true
  }
  function draw(now) {
    requestAnimationFrame(draw)
    const progress = Math.min(1,(now-start)/600)
    const pose = progress < 1 ? walking(now) : idle(now)
    if (!dirty && progress === 1 && pose === player.geometry) return
    dirty = false
    player.geometry = pose
    player.position.lerpVectors(from,to,progress)
    shadow.position.copy(player.position)
    shadow.position.y = .035
    player.position.y = .08
    const [showCoords,showTiles,showHealth,showShadow,follow] = flags
    current.visible = showTiles
    target.visible = showTiles && !!destination
    shadow.visible = showShadow
    if (follow) focus.copy(player.position)
    focus.y = .7
    camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
      .multiplyScalar(distance).add(focus)
    camera.lookAt(focus)
    renderer.render(scene,camera)
    const screen = player.position.clone()
    screen.y = 2.15
    screen.project(camera)
    bar.hidden = !showHealth || screen.z > 1
    bar.style.left = (screen.x+1)*50+'%'
    bar.style.top = (1-screen.y)*50+'%'
    coords.hidden = !showCoords
    canvas.dataset.camera = [yaw,pitch,distance].join(',')
    canvas.dataset.pose = progress < 1 ? 'walking' : 'idle'
  }
  current.position.set(to.x,.04,to.z)
  draw(performance.now())
  return (x,z,hp,settings) => {
    if (x !== to.x || z !== to.z) {
      from = to
      to = new T.Vector3(x,0,z)
      start = performance.now()
      player.rotation.y = Math.atan2(x-from.x,z-from.z)
    }
    if (destination && x === destination[0] && z === destination[1]) destination = null
    if (settings) flags = settings
    current.position.set(x,.04,z)
    coords.textContent = 'Tile  ' + (x+24) + ', ' + (z+24)
    bar.firstElementChild.style.width = hp+'%'
    dirty = true
  }
}
