import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {delimiter,join} from 'node:path'

// Use the same esbuild as compile.sh, independent of any running browser.
const cwd=fileURLToPath(new URL('..', import.meta.url))
const run=promisify(execFile)
let kernel=''
if (process.argv.includes('--wasm')) {
  const dir=await mkdtemp(join(tmpdir(),'webgl-kernel-'))
  try {
    kernel=(await run('bash',['webgl/mesh.sh',join(dir,'mesh.wasm')],{cwd})).stdout
    assert.ok(kernel,'Install Rust with the wasm32-unknown-unknown target')
  } finally {
    await rm(dir,{recursive:true,force:true})
  }
}
const {stdout:js}=await run('../../../../osrs-sdk/node_modules/.bin/esbuild',
  ['webgl/dynamic.ts','--format=esm','--bundle','--define:MODEL_WASM='+JSON.stringify(kernel)],{cwd,encoding:'buffer'})
const {DynamicPass}=await import('data:text/javascript;base64,'+js.toString('base64'))

// Deliberately reuse vertices, include back-facing, flat, hidden and
// alpha-blended faces and exercise both priority 10 and 11 queues.
let seed=243
function rand(max) {
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  return Math.floor(max*seed/4294967296)
}
const vertexCount=97,faceCount=379
const axis=()=>Float32Array.from({length:vertexCount},()=>rand(15000)/100-75)
const faces=fn=>Int32Array.from({length:faceCount},(_,i)=>fn(i))
const vertex=()=>rand(vertexCount)
const textured={
  vertexCount,faceCount,vx:axis(),vy:axis(),vz:axis(),
  i1:faces(vertex),i2:faces(vertex),i3:faces(vertex),
  c1:faces(()=>rand(65536)),c2:faces(()=>rand(65536)),
  c3:faces(i=>i%13===0 ? -2 : i%4===0 ? -1 : rand(65536)),
  priorities:Int8Array.from(faces(i=>i%12)),
  transparencies:Int8Array.from(faces(i=>i%2 ? 0 : i%6 ? rand(256) : 253)),
  bias:Int8Array.from(faces(()=>rand(256))),
  textures:Int16Array.from(faces(i=>i%3 ? -1 : rand(200))),
  textureFaces:Int8Array.from(faces(i=>i%3 ? -1 : rand(255))),
  t1:faces(vertex),t2:faces(vertex),t3:faces(vertex),
  diameter:400,radius:200,transparency:0,hue:27,saturation:-1,luminance:89,amount:87
}
const poses=[]
for (const orientation of [0,387,512,2047]) {
  const base={x:6050,y:-45,z:5600,orientation,cameraX:5900.25,cameraY:-475.75,cameraZ:4935.5,
    pitch:Math.fround(0.48),yaw:Math.fround(0.27),sorted:true,prioritySort:false}
  poses.push(
    {model:{...textured,transparencies:null},pose:{...base,sorted:false}},
    {model:textured,pose:base},
    {model:textured,pose:{...base,prioritySort:true}},
    {model:{...textured,transparency:102},pose:{...base,prioritySort:true,cameraZ:5570.5,cameraY:-115}},
    {model:{...textured,transparency:-1,amount:0,priorities:null},pose:{...base,prioritySort:true}},
    {model:{...textured,transparencies:null,textures:null,textureFaces:null,bias:null},
      pose:{...base,sorted:false}}
  )
}
for (const {model,pose} of [...poses]) if (pose.sorted) {
  poses.push({model:{...model,textureFaces:null,amount:0},pose},
    {model:{...model,textureFaces:null,textures:null,bias:null,amount:0},pose})
}
async function compareWithRuneLite() {
  const dir=await mkdtemp(join(tmpdir(),'webgl-models-'))
  try {
    const cp='../out/desktop/*'
    await run('javac',['-proc:none','--release','11','-d',dir,'-cp',cp,
       'WebGLModels.java','WebGLPoses.java','WebGLWarmup.java','webgl/ModelOracle.java'],{cwd})
    const java=run('java',['-cp',dir+delimiter+cp,'ModelOracle'],{
      cwd,encoding:'utf8',maxBuffer:16*1024*1024
    })
    java.child.stdin.end(JSON.stringify(poses,(_,value)=>ArrayBuffer.isView(value) ? Array.from(value) : value))
    return (await java).stdout.trim().split('\n').filter(line=>line.startsWith('[[')).map(line=>JSON.parse(line))
  } finally {
    await rm(dir,{recursive:true,force:true})
  }
}

// Capture the exact words sent to each GPU buffer and the state of
// the depth and color masks on each opaque draw.
const oracle=await compareWithRuneLite()
assert.equal(oracle.length,poses.length)
let depth,color
const draws=[],alphas=[],uploads=[]
const gl={
  createVertexArray:()=>({}),createBuffer:()=>({}),bindVertexArray(){},
  bindBuffer(){},
  bufferData:(_,data,usage,offset=0,length=data.length)=>uploads.push(data.slice(offset,offset+length)),
  vertexAttribPointer(){},vertexAttribIPointer(){},enableVertexAttribArray(){},
  useProgram(){},getParameter:()=>null,getUniformLocation:()=>null,uniform3i(){},uniform4i(){},
  depthMask:enabled=>{depth=enabled},colorMask:enabled=>{color=enabled},
  drawArrays:(mode,first,count)=>draws.push([first,count,depth,color])
}
const pass=new DynamicPass(gl,{}, {add:(...args)=>alphas.push(args)})
let words=0
for (const [index,{pose}] of poses.entries()) {
  const [opaque,alpha,packet]=oracle[index]
  const {cameraX,cameraY,cameraZ,pitch,yaw}=pose
  depth=color=true
  draws.length=alphas.length=0
  pass.begin(cameraX,cameraY,cameraZ,pitch,yaw)
  pass.consume(Buffer.from(packet,'base64'))
  pass.draw(0,0,0,0)
  assert.equal(uploads.length,Number(alpha.length>0)+Number(opaque.length>0))
  for (const expected of [alpha,opaque]) {
    if (!expected.length) continue
    const actual=uploads.shift()
    const label='case '+index+' '+(expected===alpha ? 'alpha' : 'opaque')
    assert.equal(actual.length,expected.length,label+' length')
    for (let i=0;i<actual.length;i++) assert.equal(actual[i],expected[i],label+' word '+i)
    words+=actual.length
  }
  const n=opaque.length/6
  assert.deepEqual(draws,!n ? [] : pose.prioritySort
    ? [[0,n,false,true],[0,n,true,false]] : [[0,n,true,true]])
  assert.ok(depth && color)
  assert.equal(alphas.length,Number(alpha.length>0))
  if (alpha.length) {
    const {x,y,z}=pose
    const temp=pose.prioritySort || poses[index].model.transparency!==0
    assert.deepEqual(alphas[0].slice(0,6),[x>>10,z>>10,1,x&1023,y-(temp?95:0),z&1023])
    assert.deepEqual(alphas[0].slice(7),[0,alpha.length/6])
  }
}
assert.equal(pass.accelerated,kernel ? 32 : 0)
// One shared camera, three consecutive records in one upload. Check
// padding, concatenated data and relative alpha offsets between models.
const batch=oracle.slice(0,3)
const {cameraX,cameraY,cameraZ,pitch,yaw}=poses[0].pose
draws.length=alphas.length=0
pass.begin(cameraX,cameraY,cameraZ,pitch,yaw)
pass.consume(Buffer.concat(batch.map(([, ,packet])=>Buffer.from(packet,'base64'))))
pass.draw(0,0,0,0)
assert.deepEqual(uploads,[1,0].map(i=>Int32Array.from(batch.flatMap(r=>r[i]))))
assert.equal(alphas[1][7],batch[1][1].length/6)
const packet=Buffer.concat(batch.map(([, ,packet])=>Buffer.from(packet,'base64')))
const previousAlpha=alphas.splice(0)
const previousDraws=draws.splice(0)
uploads.length=0
pass.begin(cameraX,cameraY,cameraZ,pitch,yaw)
pass.consume(packet)
pass.draw(0,0,0,0)
assert.equal(pass.reuses,1)
assert.equal(uploads.length,0)
assert.deepEqual(draws,previousDraws)
assert.deepEqual(alphas,previousAlpha)
pass.begin(cameraX,cameraY,cameraZ,pitch,yaw+0.1)
pass.consume(packet)
pass.draw(0,0,0,0)
assert.equal(pass.reuses,1)
assert.ok(uploads.length>0)
console.log('RuneLite model upload comparison passed', {cases:poses.length,words})

// Reuse CheerpJ's input immediately after staging. Alternate the batch
// size and change its last record without changing the packet length.
const stagedPass=new DynamicPass(gl,{}, {add(){}})
for (const [index,records] of [batch,batch,[batch[0],batch[1],oracle[8]],[batch[0]],batch,batch].entries()) {
  const source=Buffer.concat(records.map(r=>Buffer.from(r[2],'base64')))
  stagedPass.begin(cameraX,cameraY,cameraZ,pitch,yaw)
  const view=stagedPass.stage(source)
  source.fill(0)
  uploads.length=0
  stagedPass.consume(view)
  stagedPass.draw(0,0,0,0)
  const expected=[1,0].map(i=>Int32Array.from(records.flatMap(r=>r[i]))).filter(a=>a.length)
  assert.deepEqual(uploads,index===1 || index===5 ? [] : expected)
}
assert.equal(stagedPass.reuses,2)
console.log('Staged model replay and same-size animation changes passed')

// A second actor and later frames may refer to a stored pose without
// retransmitting the model. Camera motion invalidates its sorted buffer.
gl.deleteBuffer=gl.deleteVertexArray=()=>{}
const record=Buffer.from(oracle[0][2],'base64')
record.writeInt32LE(record.readInt32LE(12)|(1<<8),12)
const instance=Buffer.alloc(36)
instance.writeInt32LE(-1)
record.copy(instance,4,16,48)
const resident=new DynamicPass(gl,{}, {add:(...args)=>alphas.push(args)})
uploads.length=draws.length=alphas.length=0
resident.begin(cameraX,cameraY,cameraZ,pitch,yaw)
resident.consume(record)
resident.draw(0,0,0,0)
assert.deepEqual(uploads,[Int32Array.from([...oracle[0][0],...oracle[0][1]])])
const first=draws.splice(0)
const transparent=alphas.splice(0)
record.fill(0)
uploads.length=0
resident.begin(cameraX,cameraY,cameraZ,pitch,yaw)
resident.consume(instance)
resident.draw(0,0,0,0)
assert.equal(uploads.length,0)
assert.deepEqual(first,draws)
assert.deepEqual(transparent,alphas)
resident.begin(cameraX,cameraY,cameraZ,pitch,yaw+0.1)
resident.consume(instance)
assert.equal(uploads.length,1)
resident.release(1)
assert.throws(()=>resident.consume(instance),/Unknown NPC pose/)
resident.dispose()
console.log('Resident model replay, camera invalidation and eviction passed')

// Priming must leave no visible ranges, including transparent faces.
// Use a different camera for the first real draw and overwrite staging.
const warm=new DynamicPass(gl,{}, {add:(...args)=>alphas.push(args)})
const staged=Buffer.from(oracle[1][2],'base64')
staged.writeInt32LE(staged.readInt32LE(12)|(1<<8),12)
staged.copy(instance,4,16,48)
uploads.length=draws.length=alphas.length=0
warm.begin(cameraX,cameraY,cameraZ,pitch,yaw+0.1)
warm.prime(staged)
staged.fill(0)
warm.draw(0,0,0,0)
assert.equal(draws.length,0)
assert.equal(alphas.length,0)
assert.equal(uploads.length,1)
uploads.length=0
warm.begin(cameraX,cameraY,cameraZ,pitch,yaw)
warm.consume(instance)
warm.draw(0,0,0,0)
assert.deepEqual(uploads,[Int32Array.from([...oracle[1][0],...oracle[1][1]])])
assert.ok(draws.length && alphas.length)
warm.dispose()
console.log('Hidden pose warmup and live camera replay passed')

// Zoom changes can make a previously invisible resident model visible.
// Reuse the same matrix object to match the renderer's frame loop.
const clip=new Float32Array(16)
clip[0]=1
clip[15]=100
const visibility=new DynamicPass(gl,{}, {add:(...args)=>alphas.push(args)})
const drawVisible=data=>{
  draws.length=alphas.length=uploads.length=0
  visibility.begin(cameraX,cameraY,cameraZ,pitch,yaw,clip)
  visibility.consume(data)
  visibility.draw(0,0,0,0)
}
const original=Buffer.from(oracle[1][2],'base64')
original.writeInt32LE(original.readInt32LE(12)|(1<<8),12)
drawVisible(original)
assert.equal(visibility.culled,1)
assert.equal(draws.length+alphas.length,0)
clip[0]=0.01
drawVisible(instance)
assert.deepEqual(uploads,[Int32Array.from([...oracle[1][0],...oracle[1][1]])])
assert.ok(draws.length && alphas.length)
// Vertices straddling opposite edges must survive even when none
// intersects the viewport. Test all four rejection planes too.
clip[0]=1000
clip[12]=-1000*poses[1].pose.x
drawVisible(packet)
assert.deepEqual(uploads,[1,0].map(i=>Int32Array.from(batch.flatMap(r=>r[i]))))
for(const axis of [12,13]) for(const sign of [-1,1]) {
  clip.fill(0)
  clip[15]=100
  clip[axis]=sign*102
  drawVisible(packet)
  assert.equal(draws.length+alphas.length,0)
}
// Check the same zoom transition on an eligible sorted mesh, including
// replay from a registered packet whose original staging is gone.
const fast=Buffer.from(oracle[24][2],'base64')
fast.writeInt32LE(fast.readInt32LE(12)|(2<<8),12)
clip.fill(0)
clip[0]=1
clip[15]=100
drawVisible(fast)
assert.equal(draws.length+alphas.length,0)
fast.copy(instance,4,16,48)
instance.writeInt32LE(-2)
fast.fill(0)
clip[0]=0.01
drawVisible(instance)
assert.deepEqual(uploads,[Int32Array.from([...oracle[24][0],...oracle[24][1]])])
assert.equal(visibility.accelerated,kernel ? 2 : 0)
visibility.dispose()
console.log('Offscreen model rejection, viewport crossing, and zoom invalidation passed')
