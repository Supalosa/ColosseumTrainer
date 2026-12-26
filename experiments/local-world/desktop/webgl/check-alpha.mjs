// Run from any directory. The game build already depends on this esbuild.
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {build} from '../../../../../osrs-sdk/node_modules/esbuild/lib/main.js'

const bundle=await build({entryPoints:[fileURLToPath(new URL('./alpha.ts',import.meta.url))],
  format:'esm',bundle:true,write:false})
const {AlphaSorter,AlphaPass,alphaNatives}=await import('data:text/javascript;base64,'+
  Buffer.from(bundle.outputFiles[0].contents).toString('base64'))

// Signed 11/10/11-bit face centers. The bucket order must be stable even
// when the integer projection truncates two different depths to one.
const pack=(x,y,z)=>(x<<21)|((y&1023)<<11)|(z&2047)
const faces=new Int32Array([pack(4,2,-1),pack(-6,1,3),pack(1,-4,3),pack(0,-4,0)])
const sorter=new AlphaSorter()
for (const [sy,cy,sp,cp,order] of [
  [0,65536,0,65536,[1,2,3,0]],
  [65536,0,0,65536,[1,3,2,0]],
  [0,65536,65536,0,[0,1,2,3]],
  [0,-65536,0,65536,[0,3,1,2]],
]) {
  assert.equal(sorter.sort(faces,10,12,sy,cy,sp,cp),12)
  assert.deepEqual([...sorter.indices.slice(0,12)],order.flatMap(i=>[12+i*3,13+i*3,14+i*3]))
}
assert.equal(sorter.sort(faces,3000,0,0,65536,0,65536),0)
assert.equal(sorter.sort(new Int32Array(6501),2,0,0,65536,0,65536),0)

// Use the native adapter for Java model registration and the direct TS
// entry point for actor draws. Validate the actual order and GL state.
const calls=[]
let program='stock',vao='zone',depth=true,base,tint,indices,elements,deleted
const gl={
  CURRENT_PROGRAM:1, VERTEX_ARRAY_BINDING:2, ELEMENT_ARRAY_BUFFER:3, TRIANGLES:4, UNSIGNED_INT:5,
  getUniformLocation:(_,name)=>name,
  getParameter:id=>id===1 ? program : vao,
  useProgram:p=>{program=p},
  bindVertexArray:v=>{vao=v},
  createBuffer:()=>42,deleteBuffer:b=>{deleted=b},bindBuffer:(_,b)=>{elements=b},
  bufferData:(_,data,usage,offset,count)=>{indices=[...data.slice(offset,offset+count)]},
  uniform3i:(_,x,y,z)=>{base=[x,y,z]},
  uniform4i:(_,h,s,l,a)=>{tint=[h,s,l,a]},
  uniformMatrix4fv:()=>{},
  depthMask:b=>{depth=b},
  drawArrays:(mode,first,count)=>{
    assert.equal(program,'scene'); assert.equal(depth,false)
    calls.push({vao,base,first,count})
  },
  drawElements:(mode,count,type,offset)=>{
    assert.equal(program,'scene'); assert.equal(depth,false); assert.equal(elements,42)
    assert.equal(count,indices.length)
    calls.push({vao,base,indices})
  }
}
const pass=new AlphaPass(gl,'scene')
const natives=alphaNatives(()=>pass,error=>{throw error})
const invoke=(name,...args)=>natives['Java_WebGLAlpha_'+name](...args)
pass.begin(1024,0,0,0,0,2,new Set([7]))
pass.reset() // first frame after scene swap
invoke('orient',0,65536,0,65536,0,0,0,0)
invoke('register',1,0,1)
invoke('model',0,400,0,0,3,6,7,-1,-1,-1,-1,5)
invoke('faces',pack(0,0,-2),pack(0,0,2),0,0,0,0,0,0)
invoke('model',1,400,0,0,9,3,7,-1,-1,-1,-1,5)
invoke('faces',0,0,0,0,0,0,0,0)
vao='java-temp'
invoke('temp',1,0,0,700,0,0,6,3)
pass.add(1,0,0,50,0,0,'actor',0,3)
pass.add(1,0,0,40,0,0,'actor',3,3)
pass.add(1,0,3,900,0,0,'hidden',0,3)
assert.equal(invoke('draw',1,0,0),3)
assert.equal(invoke('draw',1,0,1),3)
assert.deepEqual(calls.splice(0),[
  {vao:'java-temp',base:[0,0,0],first:6,count:3},
  {vao:'zone',base:[1024,0,0],indices:[6,7,8,3,4,5]},
  {vao:'actor',base:[0,0,0],first:0,count:6}
])
assert.equal(program,'stock'); assert.equal(elements,null); assert.equal(depth,true)
assert.equal(pass.sortedFaces,2); assert.equal(pass.dynamicDraws,2)
assert.equal(pass.triangles,5)
assert.deepEqual(tint,[0,0,0,0])

// At 2048 units RuneLite uses the original upload order. Temp geometry
// vanishes on the next frame while static VAO bindings survive.
pass.begin(3072,0,0,0,0,2,new Set())
assert.equal(pass.draw(1,0,0),7)
pass.draw(1,0,1)
assert.deepEqual(calls.splice(0),[
  {vao:'zone',base:[1024,0,0],first:3,count:6},
  {vao:'zone',base:[1024,0,0],first:9,count:3}
])

// An object crossing the zone boundary moves to its closest zone but
// retains the base offset and VAO of the original source.
pass.begin(2500,0,500,0,0,2,new Set())
vao='crossing'
pass.register(1,0,2)
pass.model(0,1000,0,500,18,3,-1,7,0,9,1,5)
pass.faces(0)
pass.orient(0,65536,0,65536,8,9,10,11)
assert.equal(pass.draw(1,0,0),1)
assert.equal(pass.draw(2,0,0),3)
assert.deepEqual(calls.splice(0),[{vao:'crossing',base:[1024,0,0],first:18,count:3}])
assert.deepEqual(tint,[0,0,0,0])
pass.begin(1400,0,500,0,0,2,new Set())
pass.orient(0,65536,0,65536,0,0,0,0)
assert.equal(pass.draw(2,0,0),1)
pass.draw(1,0,0)
assert.deepEqual(calls.splice(0),[{vao:'crossing',base:[1024,0,0],indices:[18,19,20]}])
pass.reset()
assert.equal(pass.draw(1,0,0),1)
// Noncontiguous models must retain far-to-near order in one draw.
for (const cx of [0,4096]) {
  pass.begin(cx,0,0,0,0,2,new Set())
  vao='batch'
  pass.register(0,0,1)
  for (const [first,y] of [[3,0],[21,40]]) {
    pass.model(0,0,y,0,first,3,-1,-1,-1,-1,-1,5)
    pass.faces(0)
  }
  pass.draw(0,0,0)
  assert.deepEqual(calls.splice(0),[{vao:'batch',base:[0,0,0],indices:[21,22,23,3,4,5]}])
}
pass.reset()
pass.begin(0,0,0,0,0,0,new Set())
vao='packed'
pass.register(0,0,1)
pass.model(0,0,0,0,0,30,-1,-1,-1,-1,-1,10)
invoke('faces',0,0,0,0,0,0,0,0,6037248,14081644)
invoke('faces',pack(0,0,2),pack(0,0,1),0,0,0,0,0,0,6037248,14081644)
pass.draw(0,0,0)
assert.deepEqual(calls[0].indices.slice(0,6),[24,25,26,27,28,29])
pass.dispose()
assert.equal(deleted,42)
console.log('WebGL alpha sorting, visibility, multizone ordering, mixed VAOs and GL state passed')
