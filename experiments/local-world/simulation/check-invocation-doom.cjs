const assert = require('node:assert/strict')
const HIT = 0.3, MISS = 0.999 // every roll: a Serpent Shaman's hit of 8, or a miss
const RESET = '@mes_hl_gre@Your Doom points have reset to 0.</col>'

const wave = (type,invocations,player={x:16,y:20}) => ({wave:4,invocations,preconstructed:{player,countdown:false,reinforcements:'none',
  npcs:[{type,x:type==='jaguar-warrior' ? 17 : 21,y:20,attackPattern:null}]}})
function begin(arena,message) {
  arena.send(message)
  let frame = arena.step()
  while (!frame.mobs.length) frame = arena.step()
  return frame
}
function fight(roll,...args) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => roll
  return {arena,frame:begin(arena,wave(...args))}
}
const varbits = frame => frame.effects.filter(([kind,id])=>kind==='varbit' && id===9801).map(([,,value])=>value)
const messages = frame => frame.effects.filter(([kind])=>kind==='message').map(([,text])=>text)
const sounds = frame => frame.sounds.map(([id])=>id).filter(id=>[8025,1460].includes(id))

/** The stacks added in this frame. All their feedback must agree. */
function stacks(frame,cap,sound=8025) {
  const counts = varbits(frame)
  assert.deepEqual(messages(frame),counts.map(n=>`You now have @mes_hl_red@${n}/${cap} points</col> of @mes_hl_red@doom!</col>`))
  assert.deepEqual(sounds(frame),counts.map(()=>sound))
  assert.deepEqual(frame.effects.filter(([kind])=>kind==='playerGraphic'),counts.map(()=>['playerGraphic',2712,0,60,1]))
  for (const n of counts) assert(frame.player.includes(Buffer.from([73,n,0,4])),'splat '+n)
  return counts
}
/** Fight on until death. Returns [stacks, Hitpoints before, Hitpoints after] for each tick with a hit. */
function toDeath({arena,frame},cap) {
  const ticks = []
  for (let i=0; frame.hp; i++) {
    assert(i<200,'The player survived')
    const next = arena.step(), added = stacks(next,cap)
    if (added.length || next.hp<frame.hp) ticks.push([added,frame.hp,next.hp])
    frame = next
  }
  for (let i=0; frame.phase===2; i++) { assert(i<6); frame = arena.step() }
  assert.equal(frame.phase,4) // dead, as after any other death
  return ticks
}

// Hits of 8 alone take 13 to kill. Doom kills on the 10th and 5th, and the hit before is survived.
const control = toDeath(fight(HIT,'serpent-shaman',{}),0)
assert.deepEqual([control.length,control.flatMap(([added])=>added)],[13,[]])
for (const [doom,cap] of [[2,10],[3,5]]) {
  const ticks = toDeath(fight(HIT,'serpent-shaman',{doom}),cap)
  assert.deepEqual(ticks.map(([added])=>added),Array.from({length:cap},(_,i)=>[i+1]))
  const [,before,after] = ticks.at(-2)
  assert.deepEqual([before-after,ticks.at(-1).slice(1)],[8,[after,0]])
  assert(after>8)
}
// Tier I, through hits of 1 from Relentless.
assert.equal(toDeath(fight(0,'serpent-shaman',{doom:1,relentless:1,blasphemy:3}),15).length,15)

// Each hit of a jaguar's three counts. The last one here lands after the cap and adds nothing.
assert.deepEqual(toDeath(fight(0,'jaguar-warrior',{doom:3,relentless:1}),5).map(([added])=>added),[[1,2,3],[4,5]])

// Blocked hits add nothing.
{
  const {arena} = fight(HIT,'serpent-shaman',{doom:3})
  arena.send({prayer:21})
  for (let i=0; i<30; i++) assert.deepEqual(stacks(arena.step(),5),[])
}

// The falling javelin adds two stacks for its one hit.
{
  let {arena,frame} = fight(MISS,'javelin-colossus',{doom:1})
  for (let i=0; frame.hp===99; i++) { assert(i<60); frame = arena.step(); if (frame.hp===99) assert.deepEqual(stacks(frame,15),[]) }
  assert.deepEqual([frame.hp,stacks(frame,15,1460)],[54,[1,2]])
}

// A Solar Flare adds its stack one tick before its damage, and dies with it at the cap.
{
  let {arena,frame} = fight(MISS,'serpent-shaman',{doom:3,solarflare:1},{x:17,y:20})
  const added = [], losses = []
  for (let i=0; frame.hp && i<200; i++) {
    const next = arena.step()
    if (stacks(next,5,1460).length) added.push([i,...varbits(next)])
    if (next.hp && next.hp<frame.hp) losses.push(i)
    frame = next
  }
  assert.deepEqual(added.map(([,...counts])=>counts),[[1],[2],[3],[4],[5]])
  assert(losses.length)
  for (const tick of losses) assert(added.some(([contact])=>contact===tick-1))
  assert.equal(frame.hp,0)
  for (let i=0; frame.phase===2; i++) { assert(i<6); frame = arena.step(); assert.equal(frame.hp,0) }
  assert.equal(frame.phase,4)
}

// Stacks outlast the wave and reset, with a message, when the next one's NPCs spawn.
{
  let {arena,frame} = fight(HIT,'serpent-shaman',{doom:1})
  assert.deepEqual([varbits(frame),messages(frame)],[[0],[]])
  while (!varbits(frame).includes(1)) frame = arena.step()
  arena.send({prayer:21})
  arena.send({attack:frame.mobs[0].index})
  for (let i=0; frame.phase===2; i++) { assert(i<150); frame = arena.step(); assert(!varbits(frame).includes(0)) }
  assert.equal(frame.phase,3)
  for (let i=0; i<3; i++) assert.deepEqual(varbits(arena.step()),[])
  frame = begin(arena,wave('serpent-shaman',{doom:3}))
  assert.deepEqual([varbits(frame),messages(frame)],[[0],[RESET]])
  arena.send({prayer:21})
  // Counting starts again from 1, now out of 5. After a death there is nothing to report.
  toDeath({arena,frame},5).slice(0,1).forEach(([added])=>assert.deepEqual(added,[1]))
  frame = begin(arena,wave('serpent-shaman',{doom:3}))
  assert.deepEqual([varbits(frame),messages(frame)],[[0],[]])
}

console.log('Doom stacks, feedback, cap, hazards and reset passed')
