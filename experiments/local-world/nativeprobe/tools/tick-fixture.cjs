// Run the production worker bundle on a deterministic clock with no network APIs.
const vm = require('node:vm')
const fs = require('node:fs')
const assert = require('node:assert/strict')
let tick, now=0
const sandbox = vm.createContext({
  navigator: {userAgent:'offline'},
  performance: {now:()=>now},
  setTimeout(callback,ms) {assert.equal(ms,600); tick=()=>{now+=ms; callback()}},
  importScripts(file) {
    assert.equal(file,'arena.js')
    vm.runInContext(fs.readFileSync('out/arena.js','utf8'),sandbox)
  },
  postMessage(body) {console.log(Buffer.from(body).toString('base64'))}
})
sandbox.self = sandbox
vm.runInContext(fs.readFileSync('out/server.js','utf8'),sandbox)
const command = data=>sandbox.onmessage({data})
command('start')
command('hit')
command('pray')
tick()
command('heal')
tick()
for (let i=0;i<8;i++) tick()
command('pray')
command({target:[-5,-6]}) // inside a pillar
tick()
for (const target of [[2,-6],[3,-7],[3,-8],[2,-9],[1,-9],[0,-8],[0,-7],[1,-6]]) {
  command({target})
  tick()
}
