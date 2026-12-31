const assert = require('node:assert/strict')
const nodeWorker = require('./node-worker.cjs')
const {decode} = require('./worker-harness.cjs')
const SERUM = [10925,10927,10929,10931], BREW = [6685,6687,6689,6691], VENOM = 1000000
const IMMUNE = "You're temporarily immunised against poison."

/** A fresh worker carrying four serums, then brews. */
function world() {
  let now=0, tick, frame
  const worker = nodeWorker('?desktop&waves&setups&catalog',{
    performance:{now:()=>now},
    setTimeout(fn,ms) { tick=()=>{ now+=ms; fn() } },
    postMessage(data) { frame=Buffer.from(data) }
  })
  const send = data=>worker.onmessage({data})
  const step = data=>{
    if (data) send(data)
    tick()
    const f = decode(frame)
    f.prayer = -f.player[13]&255
    f.messages = f.effects.filter(([kind])=>kind==='message').map(([,text])=>text)
    f.poison = f.effects.filter(([kind,id])=>kind==='varp' && id===102).map(([,,high,low])=>(high<<16|low))
    return f
  }
  send('start')
  send({loadout:[...worker.catalog.presets[0].ids.slice(0,11),...Array(4).fill(SERUM[0]),...Array(24).fill(BREW[0])]})
  step()
  return {send,step,math:worker.Math}
}

// Doses, messages, stats and immunity in the waiting room.
{
  const {step} = world()
  let levels
  for (let i=0; i<6; i++) {
    levels = step({eat:4+(i>>2),item:BREW[i%4]}).levels
    step(); step()
  }
  assert(levels[4]<=99-34)
  const boosted = levels[1]
  assert(boosted>99)
  const lines = left=>[IMMUNE,"You're cured from disease.","You've become immunised against disease.",'You drink some of your Sanfew Serum.',left]
  let f = step({eat:0,item:SERUM[0]})
  assert.deepEqual(f.messages,lines('You have 3 doses of potion left.'))
  assert.deepEqual(f.poison,[-20])
  assert.deepEqual(f.sounds,[[2401,0]])
  // Level 99 restores 33. A boost stays.
  assert.deepEqual([f.levels[4],f.levels[1]],[levels[4]+33,boosted])
  const first = f.ticks
  const steps = []
  const later = []
  for (let t=1; t<=65; t++) {
    const dose = {20:1,40:2,50:3}[t]
    f = step(dose && {eat:0,item:SERUM[dose]})
    if (dose) later.push(f.messages.at(-1))
    if (f.poison.length) steps.push([t,...f.poison])
  }
  // Another dose renews the immunity without restarting the 30-tick clock.
  assert.deepEqual(steps,[[30,-19],[40,-20],[60,-19]])
  assert.deepEqual(later,['You have 2 doses of potion left.','You have 1 dose of potion left.','You have finished your potion.'])
}

// Venom ignores immunity. One dose turns it into poison, and the next cures it.
for (const doses of [1,2]) {
  const {send,step,math} = world()
  math.random = ()=>0.999
  step({eat:0,item:SERUM[0]})
  send({wave:4,invocations:{mantimayhem:2},preconstructed:{player:{x:16,y:20},
    countdown:false,reinforcements:'none',npcs:[{type:'manticore',x:21,y:20,attackPattern:'r'}]}})
  let f = step()
  while (!f.shots.length) f = step()
  math.random = ()=>0.1 // the first orb's hits land
  f = step()
  math.random = ()=>0.999
  while (!f.poison.includes(VENOM)) f = step()
  const seen = []
  let hp = f.hp
  for (let t=1; t<=70; t++) {
    const eat = t===3 || t===6 && doses===2
    f = step(eat ? {eat:0,item:SERUM[t===3 ? 1 : 2]} : undefined)
    if (eat) assert.equal(f.messages.includes(IMMUNE),t===6)
    for (const value of f.poison) seen.push(value)
    if (f.hp<hp-1) seen.push('hit '+(hp-f.hp))
    hp = f.hp
  }
  assert.deepEqual(seen,doses===1 ? [26,25,'hit 6',24,'hit 5'] : [26,-20,-19,-18])
}
console.log('Sanfew serum doses, restore, immunity, venom and poison passed')
