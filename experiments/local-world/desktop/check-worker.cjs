// Exercise the bundled desktop worker on a deterministic clock, with no DOM or network.
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const read = name => fs.readFileSync(path.join(__dirname, '../out', name), 'utf8')
let tick
const frames = []
const sandbox = vm.createContext({
  location: {search:'?desktop'}, TextEncoder,
  navigator: {userAgent:'offline'},
  performance: {now:()=>0},
  setInterval(callback,ms) { assert.equal(ms,600); tick=callback },
  importScripts(file) {
    assert.equal(file,'arena.js')
    vm.runInContext(read(file),sandbox)
  },
  postMessage(body) { frames.push(Buffer.from(body)) }
})
sandbox.self = sandbox
vm.runInContext(read('server.js'),sandbox)
const send = data => sandbox.onmessage({data})
const step = data => {
  send(data)
  tick()
  assert.equal(frames.length,1)
  return frames.shift()
}
assert.equal(frames.length,2)
const spawn = frames.shift()
assert.equal(spawn.length,4608)
assert.equal(spawn.readUInt32BE(), (1823<<16) | (3114<<2))
const initial = frames.shift()
assert.equal(initial[115],2) // appearance mask
assert(initial.subarray(117).includes('reniarT')) // reverse-encoded appearance
const energy = frame => frame.readUInt16BE(frame.length-58)
const inventory = (frame,slot) => frame.readUInt16LE(28+slot*3)-1
const equipment = (frame,slot) => frame.readUInt16LE(frame.length-48+slot*3)-1
assert.equal(energy(initial),10000)
assert.equal(initial.readUInt16BE(initial.length-52),94)
assert.deepEqual([4,5,6,7].map(i=>inventory(initial,i)),[20997,12954,6585,23995])
assert.equal(equipment(initial,3),22325)
assert.deepEqual([...initial.subarray(-6)],[45,0,0,0,0,0])
send('start')
const eat = step({eat:2})
assert.deepEqual([0,1,2,3].map(i=>eat.readUInt16LE(28+i*3)), [386,386,0,386])
assert.equal(eat[115],64) // animation mask
const blocked = step({target:[-5,-6]})
assert.equal(blocked[112],0)
const east = step({target:[2,-6]})
assert.equal(east[112],0x98)

// Child IDs 9..37 of the fixed prayer book, in widget order.
const bits = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,20,22,19,21,23,24,25,26,27,28]
const disabled = new Set([15,16,17,24,26,37])
const flags = frame => frame[17]<<24 | frame[16]<<16 | frame[19]<<8 | frame[18]
for (let prayer=9; prayer<=37; prayer++) {
  const expected = disabled.has(prayer) ? 0 : 1<<bits[prayer-9]
  assert.equal(flags(step({prayer})),expected,'Activate '+prayer)
  assert.equal(flags(step({prayer})),0,'Deactivate '+prayer)
}

// Test all 16 two-tile directions. Each test returns to the same open tile.
const run = step({run:true})
assert.deepEqual([...run.subarray(-6)],[45,0,0,0,1,0])
let direction = 0
for (let y=-2; y<=2; y++) for (let x=-2; x<=2; x++) {
  if (Math.max(Math.abs(x), Math.abs(y)) !== 2) continue
  const move = step({target:[2+x,-6-y]})
  assert.deepEqual([...move.subarray(112,-58)],[0xe0|direction++,0x7f,0xf4,0x80,0x40,130])
  assert(energy(move)<energy(run))
  step({target:[2,-6]})
}
const single = step({target:[3,-6]})
assert.equal(single[112],0x98) // last single tile uses ordinary walking
const walk = step({run:true})
assert(energy(walk)>energy(single))
assert.deepEqual([...walk.subarray(-6)],[45,0,0,0,0,0])
assert.equal(step({target:[5,-6]})[112],0x98)
assert.equal(step({})[112],0x98)

// The worker validates the item ID against the selected slot. The SDK handles
// the swap, including moving a conflicting two-handed weapon to a free slot.
const bow = step({equip:4, item:20997})
assert.equal(equipment(bow,3),20997)
assert.equal(inventory(bow,4),22325)
assert.equal(bow[115],2)
const model = Buffer.from(bow.subarray(117,117+256-bow[116])).reverse()
assert.equal(model.readUInt16BE(9),2048+20997)
for (const invalid of [{equip:4,item:20997},{unequip:3,item:22325},{equip:0,item:385},{eat:4},{equip:28,item:20997}]) {
  const rejected = step(invalid)
  assert.equal(equipment(rejected,3),20997)
  assert.equal(inventory(rejected,4),22325)
  assert.equal(rejected.length,115+58)
}
const shield = step({equip:5, item:12954})
assert.equal(equipment(shield,3),-1)
assert.equal(equipment(shield,5),12954)
assert.equal(inventory(shield,2),20997) // the consumed shark's slot
const blade = step({equip:7, item:23995})
assert.equal(equipment(blade,3),23995)
assert.equal(equipment(blade,5),12954)
const scythe = step({equip:4, item:22325})
assert.equal(equipment(scythe,3),22325)
assert.equal(equipment(scythe,5),-1)
assert.equal(inventory(scythe,4),23995)
assert.equal(inventory(scythe,5),12954)
const fury = step({equip:6, item:6585})
assert.equal(inventory(fury,6),29801)
assert.equal(equipment(fury,2),6585)
for (const slot of [0,1,2,3,4,7,9,10,12,13]) {
  const item = equipment(fury,slot)
  const removed = step({unequip:slot,item})
  assert.equal(equipment(removed,slot),-1)
  assert.equal(inventory(removed,7),item)
  const worn = step({equip:7,item})
  assert.equal(inventory(worn,7),-1)
  assert.equal(equipment(worn,slot),item)
}

// A running player may also change appearance and eat in the same tick.
send({run:true})
send({equip:4,item:23995})
send({eat:1})
const combined = step({target:[7,-6]})
assert.deepEqual([...combined.subarray(112,117)],[0xe8,0x7f,0xf4,0xc2,0x40])
assert.deepEqual([...combined.subarray(-62,-58)],[130,3,189,128])
assert.equal(equipment(combined,3),23995)
assert.equal(inventory(combined,1),-1)
// Exhaustion turns run off and an empty orb cannot be toggled on.
let tired = combined
for (let i=0; i<300 && energy(tired)>0; i++)
  tired = step({target:[i%2 ? 7 : 5,-6]})
assert.equal(energy(tired),0)
assert.equal(tired.at(-2),0)
const recovery = step({run:true})
assert(energy(recovery)>0)
assert.equal(recovery.at(-2),0)
console.log('Local spawn, appearance, food, walking, running, energy, equipment, collision and 29 prayer controls passed')
