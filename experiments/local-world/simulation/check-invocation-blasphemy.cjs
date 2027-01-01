const assert = require('node:assert/strict')
const MELEE = 23, MISS = 0.999
const points = frame => -frame.player[13] & 255
const praying = frame => frame.player[19] === 64 // Protect from Melee

function start(roll, message) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => MISS
  arena.send(message)
  let frame = arena.step()
  while (!frame.mobs.length) frame = arena.step()
  arena.math.random = () => roll
  return {arena,frame}
}
const fight = (type,roll,invocations) => start(roll,{wave:4,invocations,preconstructed:{player:{x:16,y:20},
  countdown:false,reinforcements:'none',npcs:[{type,x:21,y:20,attackPattern:type==='manticore' ? 'r' : null}]}})
/** Step to the next tick that costs Hitpoints: [Hitpoints lost, prayer lost]. */
function nextHit(fight) {
  for (let i=0; i<60; i++) {
    const before = fight.frame
    fight.frame = fight.arena.step()
    if (fight.frame.hp<before.hp) return [before.hp-fight.frame.hp,points(before)-points(fight.frame)]
  }
  assert.fail('No hit')
}

// tier x floor(damage / 5), in the hit's own frame. 20% steps of the damage would take 10 at tier III.
for (const [tier,drain] of [[0,0],[1,3],[2,6],[3,9]])
  assert.deepEqual(nextHit(fight('javelin-colossus',0.35,tier ? {blasphemy:tier} : {})),[17,drain])
assert.deepEqual(nextHit(fight('serpent-shaman',0.05,{blasphemy:3})),[1,0])

// Two hits on one tick are rounded separately: 9 and 9, where 18 would drain 9.
assert.deepEqual(nextHit(fight('manticore',0.25,{mantimayhem:1,blasphemy:3})),[18,6])

// The falling javelin drains too. Every normal throw misses.
assert.deepEqual(nextHit(fight('javelin-colossus',MISS,{blasphemy:3})),[45,27])

// So does a Solar Flare. The far, passive jaguar never attacks.
assert.deepEqual(nextHit(start(MISS,{wave:11,aggressive:false,invocations:{solarflare:1,blasphemy:3},preconstructed:{player:{x:19,y:20},
  countdown:false,reinforcements:'none',npcs:[{type:'jaguar-warrior',x:33,y:28,attackPattern:null}]}})),[20,12])

// Running out stops at 0, and the prayer goes off two ticks later.
{
  const last = fight('serpent-shaman',MISS,{blasphemy:3})
  last.arena.send({prayer:MELEE})
  for (let i=0; points(last.frame)>4; i++) { assert(i<900); last.frame = last.arena.step() }
  last.arena.math.random = () => 0.35 // a hit of 10 drains 6
  nextHit(last)
  const frames = [last.frame,last.arena.step(),last.arena.step()]
  assert.deepEqual(frames.map(points),[0,0,0])
  assert.deepEqual(frames.map(praying),[true,true,false])
}

// Sol's slams go through Protect from Melee, but only drain without it. The last takes 7 of 23: overkill drains.
{
  const sol = start(0.3,{wave:12,invocations:{blasphemy:3}})
  assert.deepEqual([1,2,3,4,5].map(()=>nextHit(sol)),[[23,12],[23,12],[23,12],[23,12],[7,12]])
  const prayed = start(0.3,{wave:12,invocations:{blasphemy:3}})
  prayed.arena.send({prayer:MELEE})
  for (let i=0; i<4; i++) assert(nextHit(prayed)[1]<=1) // the prayer's own drain
  assert(praying(prayed.frame))
}

console.log('Blasphemy drain, rounding, exclusions and running out passed')
