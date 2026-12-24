const assert = require('node:assert/strict')
const {spawn,initial,send,step,math} = require('./worker-harness.cjs')('?desktop&waves')
const inventory = (frame,slot) => frame.player.readUInt16LE(28+slot*3)-1
const equipment = (frame,slot) => frame.player.readUInt16LE(frame.player.length-48+slot*3)-1
const boosted = [118,118,118,112,99]
assert.equal(spawn.readUInt32BE(),(1815<<16)|(3108<<2))
assert.deepEqual([initial.wave,initial.phase,initial.ticks],[10,0,0])
assert.deepEqual(initial.levels,boosted)
assert.deepEqual(Array.from({length:14},(_,i)=>equipment(initial,i)),[
  26382,21295,12002,27275,30753,-1,-1,30756,-1,31106,31097,-1,28307,33595
])
assert.deepEqual(Array.from({length:28},(_,i)=>inventory(initial,i)),[
  27610,26235,22325,20997,33639,22322,12695,22461,23995,22981,28310,27238,
  29801,28951,27235,27241,13652,6685,6685,6685,6685,3024,3024,3024,23685,23733,30875,-1
])

// Each potion is an independent SDK item with a three-tick drink cooldown.
const brew = step({eat:17,item:6685})
assert.deepEqual([brew.hp,inventory(brew,17),inventory(brew,18)],[115,6687,6685])
assert.deepEqual(brew.levels,[105,120,105,99,88])
assert.equal(inventory(step({eat:18,item:6685}),18),6685)
step()
const restore = step({eat:21,item:3024})
assert.equal(inventory(restore,21),3026)
assert.equal(restore.levels[4],99)
step()
step()
assert.equal(inventory(step({eat:7,item:22461}),7),22464)

const setup = step({wave:2,setup:true})
assert.deepEqual([setup.wave,setup.phase,setup.hp,inventory(setup,17)],[2,0,99,6685])
assert.deepEqual(setup.levels,boosted)
assert.equal(step().phase,0)

function start(wave,options={}) {
  send({wave,...options})
  for (let i=0; i<5; i++) {
    const frame = step()
    assert.deepEqual([frame.wave,frame.phase,frame.mobs.length,frame.hp],[wave,1,0,99])
    assert.equal(frame.shots.length,0)
  }
  const spawned = step()
  assert.equal(spawned.phase,2)
  assert.equal(spawned.ticks,0)
  return spawned
}

const passive = start(2,{south:true,aggressive:false})
assert.deepEqual(passive.mobs.slice(3).map(m=>[m.x,m.y]).sort(),[[1821,3103],[1824,3099]])
for (let t=1;t<=10;t++) {
  const frame = step()
  assert.equal(frame.ticks,t)
  assert.deepEqual(frame.mobs,passive.mobs)
  assert.equal(frame.shots.length,0)
}

// Fix the formation and roll misses so every wave reaches reinforcements.
math.random = () => 0.999
const shadowTarget = start(1,{aggressive:false}).mobs[0]
const cast = step({attack:shadowTarget.index})
assert.equal(cast.spot,2125)
assert.equal(cast.shots[0].delay,56)
assert.equal(step().spot,-1)
assert.deepEqual(cast.shots.map(s=>[s.id,s.source,s.target]),[[2126,0,shadowTarget.index]])
const bowTarget = start(1,{aggressive:false}).mobs[0]
send({equip:0,item:27610})
send({attack:bowTarget.index})
let shot
for (let i=0; i<6; i++) {
  shot = step()
  if (shot.shots.length) break
}
assert.equal(equipment(shot,3),27610)
assert.deepEqual(shot.shots.map(s=>[s.id,s.delay,s.end]),[[2291,0,15],[2007,15,30],[2007,30,45]])
assert.equal(shot.shots[0].target,bowTarget.index)
assert.equal(shot.shots[1].source,bowTarget.index)
assert.equal(shot.shots[2].source,shot.shots[1].target)

const warband = [12816,12814,12815]
const shaman=12811, javelin=12817, manticore=12818, shockwave=12819
const compositions = [
  [shaman], [shaman,javelin], [shaman,javelin,javelin],
  [manticore,shaman], [manticore,shaman,javelin], [manticore,shaman,javelin,javelin],
  [manticore,javelin,shockwave], [manticore,javelin,javelin,shockwave],
  [manticore,manticore,javelin], [manticore,manticore,javelin,javelin],
  [manticore,manticore,javelin,shockwave]
]
const projectileSources = new Map([
  [9,12814], [130,12815], [1459,shaman], [2673,javelin], [1341,shockwave],
  [2681,manticore], [2683,manticore], [2685,manticore]
])
const seenShots = new Set()
const charges = new Set()
for (const [i,composition] of compositions.entries()) {
  const {mobs} = start(i+1)
  assert.deepEqual(mobs.map(m=>m.id),[...warband,...composition])
  assert(mobs.every(m=>m.hp===m.maxHp && m.hp>0))
  assert.equal(new Set(mobs.map(m=>m.index)).size,mobs.length)
  const first = step().mobs[0]
  assert.notDeepEqual([first.x,first.y],[mobs[0].x,mobs[0].y])
  for (let t=2; t<=66; t++) {
    const frame = step()
    assert.equal(frame.mobs.length,mobs.length)
    for (const mob of frame.mobs) {
      for (const orb of mob.orbs) if (orb !== -1) {
        assert.equal(mob.id,manticore)
        charges.add(orb)
      }
    }
    for (const shot of frame.shots) {
      const source = frame.mobs.find(m=>m.index===shot.source)
      assert(source)
      assert.equal(source.id,projectileSources.get(shot.id))
      assert.equal(shot.target,0)
      assert.deepEqual([shot.toX,shot.toY],[1815,3108])
      assert(shot.end > shot.delay)
      if (shot.id===2673) assert.deepEqual([shot.delay,shot.end],[58,90])
      if (shot.id===1459) assert.equal(shot.delay,67)
      seenShots.add(shot.id)
    }
  }
  const extra = step().mobs.slice(mobs.length)
  const reinforcements = [[12810],[shaman,12810],[12812],[shaman,12812]]
  assert.deepEqual(extra.map(m=>m.id),reinforcements[Math.floor(i/3)])
  if (i>=6) assert.equal(extra.find(m=>m.id===12812).animation,10845)
  // The SDK promotes new mobs to the front of its array on the next tick.
  const moved = step().mobs
  for (const mob of [...mobs,...extra])
    assert.equal(moved.find(m=>m.index===mob.index)?.id,mob.id)
}

assert.deepEqual(charges,new Set([2681,2683,2685]))
assert.deepEqual(seenShots,new Set(projectileSources.keys()))

// Defeat, restart and win using only normal worker inputs and seeded rolls.
let seed = 1
math.random = () => (seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) / 2**32
let state = start(11)
for (let t=0; t<100 && state.phase===2; t++) state = step()
assert.deepEqual([state.wave,state.phase,state.mobs.length,state.hp],[11,4,0,0])
seed = 1
state = start(1)
send({equip:2,item:22325}) // swap the Shadow for the scythe
send({prayer:21}) // Protect from Magic
let attacked=false, damaged=false, died=false
for (let t=0; t<120 && state.phase===2; t++) {
  const target = state.mobs.find(m=>m.hp>0)
  if (target) send({attack:target.index})
  state = step()
  assert.equal(equipment(state,3),22325)
  assert.equal(inventory(state,2),27275)
  attacked ||= state.mobs.some(m=>[10850,10853,10856,10859].includes(m.animation))
  damaged ||= state.mobs.some(m=>m.damage>0 && m.hp<m.maxHp)
  for (const mob of state.mobs) if (!mob.hp) assert.equal(mob.facing,0)
  died ||= state.mobs.some(m=>m.hp===0 && [10852,10855,10858,10860].includes(m.animation))
}
assert(attacked && damaged && died)
assert.equal(state.phase,3)
assert.equal(step().phase,3)
assert.equal(start(2).mobs.length,5)

// Both possible prayer orders. The second manticore holds its charged
// graphics for five extra ticks while the first one fires.
for (const roll of [0.31,0.79]) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => roll
  arena.send({wave:9,south:true,aggressive:true})
  const order = roll < 0.5 ? [2683,2681,2685] : [2681,2683,2685]
  for (let tick = -5; tick <= 19; tick++) {
    const frame = arena.step()
    if (tick < 0) continue
    const pair = frame.mobs.filter(mob => mob.id === manticore)
    assert.equal(pair.length,2)
    for (const [i,mob] of pair.entries()) {
      const launch = 12 + i*5
      const expected = order.map((id,slot) =>
        (tick >= 7+slot && tick < launch+slot) || (i===0 && tick>=17+slot) ? id : -1)
      assert.deepEqual(mob.orbs,expected)
      const shots = frame.shots.filter(shot=>shot.source===mob.index)
      assert.deepEqual(shots.map(shot=>shot.id),tick>=launch && tick<launch+3 ? [order[tick-launch]] : [])
    }
  }
}

console.log('Trainer setup, gear, potions, all 11 waves, reinforcements, projectiles, manticore charges, combat, defeat, retry and victory passed')
