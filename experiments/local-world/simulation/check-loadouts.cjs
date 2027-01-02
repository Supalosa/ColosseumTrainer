const assert = require('node:assert/strict')
const nodeWorker = require('./node-worker.cjs')
const {decode} = require('./worker-harness.cjs')

let now=0, tick, frame
const worker = nodeWorker('?desktop&waves&setups&catalog',{
  performance:{now:()=>now},
  setTimeout(fn,ms) { tick=()=>{ now+=ms; fn() } },
  postMessage(data) { frame=Buffer.from(data) }
})
const send = data=>worker.onmessage({data})
const {items,presets:[waves,sol,mid]} = worker.catalog
const inventory = slot=>Math.max(0,decode(frame).player.readUInt16LE(28+slot*3)-1)
const floor = ()=>decode(frame).items.map(item=>item.id)
function gear() {
  const body=decode(frame).player
  return [0,1,2,3,4,5,7,9,10,12,13].map(slot=>Math.max(0,body.readUInt16LE(body.length-48+slot*3)-1))
    .concat(Array.from({length:28},(_,i)=>inventory(i)))
}
// Potions and food come first in the catalog, then equipment by value.
const bank=items.map(item=>item.id), firstWorn=items.findIndex(item=>item.slot>=0)
assert(items.slice(firstWorn).every(item=>item.slot>=0))
assert.deepEqual([22325,26382,19547,24271,29025,29022,29028,29806,9243].map(id=>bank.indexOf(id)).filter((at,i,all)=>at<firstWorn || at<=all[i-1]),[])
send('start')
assert.deepEqual(gear(),Array.from(waves.ids))
// Fill the preset's empty slots, so the next shark lands under the player.
const empty=[...waves.ids.slice(11).keys()].filter(i=>!waves.ids[11+i])
const full=waves.ids.map((id,i)=>i>=11 && !id ? 385 : id)
for (const _ of empty) send({spawn:385})
send({spawn:385})
send({drop:4,item:385})
tick()
assert.deepEqual(gear(),Array.from(full))
assert.deepEqual(floor(),[385])
send({drop:4,item:29801})
send({spawn:999999})
tick()
assert.equal(inventory(4),0)
for (const {id,name} of items) {
  assert.ok(name)
  send({spawn:id})
  tick()
  assert.equal(inventory(4),id,name)
  send({drop:4,item:id})
}
// Worn from the inventory, each goes to its own slot.
for (const [id,slot] of [[29028,0],[24271,0],[19547,2],[29022,4],[29025,6],[29806,8]]) {
  send({loadout:[...Array(11).fill(0),id,...Array(27).fill(0)]})
  send({equip:0,item:id})
  tick()
  assert.equal(gear()[slot],id)
  assert.equal(inventory(0),0)
}
// The built-in setups start with seeking dragon arrows, and a saved setup with dragon arrows keeps them.
for (const {ids} of [waves,sol,mid]) assert.equal(ids[10],33595)
assert.deepEqual([33595,11212].map(id=>items.find(item=>item.id===id)?.slot),[10,10])
send({loadout:sol.ids.with(10,11212)})
tick()
assert.deepEqual(gear(),Array.from(sol.ids).with(10,11212))
send({loadout:sol.ids})
tick()
assert.deepEqual(gear(),Array.from(sol.ids))
// Dropped items stay on the floor, as in the game.
assert.deepEqual(floor(),[385,29801,...items.map(item=>item.id)])
for (const [slot,item] of [[0,385],[5,22322],[12,-1],[15,999999]]) {
  const invalid=sol.ids.slice()
  invalid[slot]=item
  send({loadout:invalid})
  tick()
  assert.deepEqual(gear(),Array.from(sol.ids))
}
// The last row is free, so the shark lands in slot 24.
send({loadout:waves.ids.map((id,i)=>i<11+24 ? id : 0)})
send({spawn:385})
send({drag:24,to:26,item:385,other:0})
send({equip:0,item:23995})
send({eat:17,item:6685})
tick()
const custom=gear()
assert.equal(custom[3],23995)
assert.equal(inventory(26),385)
assert.equal(inventory(17),6687)
send({loadout:custom})
send({wave:2})
tick()
const started=floor()
send({loadout:waves.ids})
send({drop:26,item:385})
send({spawn:385})
tick()
// Only the drop applies in combat. Restarting returns the shark to slot 26
// and leaves the floor as it was at the start.
assert.deepEqual(gear(),custom.map((id,i)=>i===11+26 ? 0 : id))
assert.deepEqual(floor(),[...started,385])
send({wave:2,setup:true})
tick()
assert.deepEqual(gear(),custom)
assert.deepEqual(floor(),started)
// A quiver's ammunition follows the 39 items as a 40th, and a teleport takes its slot on the client as empty.
const quiver = ()=>decode(frame).effects.filter(([kind])=>kind==='quiverAmmo').map(([,id])=>id)
const CROSSBOWS=34681, BOLTS=34696, ARROWS=33595, QUIVER=28951
assert.deepEqual([CROSSBOWS,BOLTS].map(id=>{ const {slot,twoHanded}=items.find(item=>item.id===id); return [slot,twoHanded] }),[[3,true],[10,false]])
send({loadout:mid.ids})
tick()
assert.deepEqual(quiver(),[],'a setup of 39 items sends nothing new')
const armed=Array.from(mid.ids).with(3,CROSSBOWS).with(11,BOLTS)
send({loadout:armed})
send({equip:0,item:BOLTS})
tick()
assert.deepEqual(gear(),armed.with(11,0))
assert.deepEqual(quiver(),[BOLTS])
// A weapon with poses of its own names their cache sequences: idle, turn, walk, back, left, right and run.
const poses=[15110,15111,15111,15111,15111,15111,15112].flatMap(id=>[id>>8,id&255])
assert(decode(frame).player.includes(Buffer.from(poses.reverse().map(value=>value+128))))
tick()
assert.deepEqual(quiver(),[])
// The setup editor saves that as 40 items. A start and a restart keep them, also with the quiver off.
const dual=[...armed.with(11,0),BOLTS]
for (const setup of [dual,dual.with(1,21295)]) {
  send({loadout:setup})
  send({wave:2})
  tick()
  send({unequip:14,item:BOLTS})
  tick()
  assert.deepEqual([inventory(0),...quiver()],[BOLTS,0])
  send({wave:2,setup:true})
  tick()
  assert.deepEqual(gear(),setup.slice(0,39))
  assert.deepEqual(quiver(),[BOLTS])
}
// Only ammunition fits, a full inventory keeps it in, and a bank deposit leaves it there.
for (const wrong of [385,CROSSBOWS,999999]) send({loadout:dual.with(39,wrong)})
send({loadout:dual.map((id,i)=>i>=11 && i<39 && !id ? 385 : id)})
send({unequip:14,item:BOLTS})
send({unequip:14,item:ARROWS})
send({removeWorn:true})
tick()
assert.deepEqual(gear().slice(0,11),Array(11).fill(0))
assert(!gear().includes(BOLTS))
send({loadout:gear().slice(0,11).concat(Array(28).fill(0))})
tick()
assert.deepEqual(quiver(),[0])
// A setup's potions: attack, strength, defence, ranged and magic levels, then the two divine timers.
const levels = () => { const {levels,combat,ranged}=decode(frame); return [...levels,combat>0,ranged>0] }
const usual=[118,118,118,112,99,false,false]
assert.deepEqual(levels(),usual)
assert.deepEqual([mid.ids[1],mid.ids[3],mid.midWave],[28951,20997,true])
for (const {potions} of [waves,sol,mid]) assert.deepEqual([...potions],[23685,23733])
send({loadout:mid.ids,potions:[23733]})
tick()
assert.deepEqual(gear(),Array.from(mid.ids))
assert.deepEqual(levels(),[99,99,99,112,99,false,true])
for (let i=0;i<250;i++) tick()
assert.deepEqual(levels(),[99,99,99,112,99,false,true])
send({loadout:mid.ids,potions:[2444]})
tick()
assert.deepEqual(levels(),[99,99,99,112,99,false,false])
send({loadout:mid.ids,potions:[12695,999999]})
tick()
assert.deepEqual(levels(),[118,118,118,99,99,false,false])
for (let i=0;i<250;i++) tick()
assert(levels()[0]<118)
// Start brings them back to full, a restart gives them again, and a plain preset leaves them alone.
send({wave:2})
tick()
assert.deepEqual(levels(),[118,118,118,99,99,false,false])
send({wave:2,setup:true})
tick()
assert.deepEqual(levels(),[118,118,118,99,99,false,false])
send({loadout:sol.ids})
tick()
assert.deepEqual(levels(),[118,118,118,99,99,false,false])
send({loadout:sol.ids,potions:[]})
tick()
assert.deepEqual(levels(),[99,99,99,99,99,false,false])
// A ranging potion boosts ranged alone, a dose at a time, and its lower doses have IDs of their own.
send({loadout:[...sol.ids.slice(0,11),2444,...Array(27).fill(0)],potions:[]})
tick()
for (const [item,left] of [[2444,169],[169,171],[171,173],[173,0]]) {
  send({eat:0,item})
  for (let i=0;i<4;i++) tick()
  assert.equal(inventory(0),left)
  assert.deepEqual(levels(),[99,99,99,112,99,false,false])
}
send({loadout:[...sol.ids.slice(0,11),169,171,173,...Array(25).fill(0)]})
tick()
assert.deepEqual([0,1,2].map(inventory),[169,171,173])
send({wave:2,tutorial:'shaman-shuffle'})
tick()
assert.deepEqual(levels(),usual,'a lesson ignores the setup')
console.log(items.length+' spawnable items, potions, drop, drag, preset validation, combat lock and restart passed')
