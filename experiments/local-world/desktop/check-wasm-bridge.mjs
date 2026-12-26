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
