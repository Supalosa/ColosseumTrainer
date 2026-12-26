import assert from 'node:assert/strict'
import {wasmBridge} from './wasmgc.mjs'

const commands=[]
const bridge=wasmBridge({}, {}, {postMessage: value=>commands.push(value)})
const app=bridge.app('')
const {Java_WasmDesktop_chars:chars,Java_WasmDesktop_pair:pair,Java_WasmDesktop_publish:publish}=bridge.natives
function send(channel,text) {
  const packed=i=>text.charCodeAt(i) | (text.charCodeAt(i+1)<<16)
  let i=0
  for(;i+8<=text.length;i+=8) chars(packed(i),packed(i+2),packed(i+4),packed(i+6))
  for(;i<text.length;i+=2) pair(text.charCodeAt(i),i+1<text.length ? text.charCodeAt(i+1) : -1)
  publish(channel)
}

for(const length of [0,1,7,8,9,1023,1024,1025,2047,2048,2051]) {
  const text='Wave 10 · 🌙'.repeat(200).slice(0,length)
  send(0,text)
  send(1,'GPU '+length)
  send(2,JSON.stringify({wave:10,phase:'active'}))
  assert.equal(app.status(),text)
  assert.equal(app.frameSettings(),'GPU '+length)
  assert.deepEqual(commands.pop(),{wave:10,phase:'active'})
}

// Simulate the worker's transferable Uint8Array and Java's little-endian
// read, including unaligned slices and all possible tail lengths.
const {Java_WasmDesktop_pendingFrames:pending,Java_WasmDesktop_nextLength:nextLength,
  Java_WasmDesktop_nextWord:word}=bridge.natives
assert.equal(nextLength(),-1)
const packets=[0,1,2,3,4,5,6,7,255,256,1023,4608].map(n=>
  Uint8Array.from({length:n+2},(_,i)=>i*157+212).subarray(1,n+1))
for (const packet of packets) app.receive(packet)
for (const [index,packet] of packets.entries()) {
  assert.equal(pending(),packets.length-index)
  const length=nextLength()
  assert.equal(length,packet.length)
  const bytes=new Uint8Array(length)
  for (let i=0;i<length;i+=4) {
    const value=word(i)
    for (let j=0;j<4;j++) bytes[i+j]=value>>>(j*8)
  }
  assert.deepEqual(bytes,packet)
}
assert.equal(nextLength(),-1)
assert.equal(pending(),0)
console.log('WasmGC binary snapshot order and tail lengths passed')
