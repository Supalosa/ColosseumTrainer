const assert = require('node:assert/strict')
const inventory = (frame,slot) => frame.player.readUInt16LE(28+slot*3)-1
const RANGE=22, MAGIC=21, MELEE=23
const orbs = [2683,2681,2685] // ranged, magic, melee
const miss = () => 0.999
const hit = () => 0.1 // every style hits, for 3

/** Start a fight with one charged manticore. The first frame has it on the map. */
function fight(tier) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = miss
  arena.send({wave:4, invocations:tier ? {mantimayhem:tier} : {}, preconstructed:{player:{x:16,y:20},
    countdown:false, reinforcements:'none', npcs:[{type:'manticore',x:21,y:20,attackPattern:'r'}]}})
  let frame = arena.step()
  while (!frame.mobs.length) frame = arena.step()
  return {arena,frame}
}
const splats = frame => frame.sounds.filter(([id])=>id===509 || id===510 || id>=2841 && id<=2845).length
const venomed = frame => frame.effects.some(([kind,text])=>kind==='message' && text==='You have been poisoned by venom!')

// Each orb launches at cycles 0 and 5, lands together, and has its own splat. One sound starts the volley.
for (const tier of [0,1,2]) {
  const {arena} = fight(tier)
  let frames = [arena.step()]
  while (!frames[0].shots.length) frames = [arena.step()]
  for (let i=0; i<3; i++) frames.push(arena.step())
  const index = frames[0].mobs[0].index
  assert.deepEqual(frames.map(f=>f.shots.map(s=>[s.id,s.delay,s.end,s.source,s.target])),[...orbs.map(id =>
    (tier ? [0,5] : [0]).map(start=>[id,start,30,index,0])),[]])
  assert.deepEqual(frames.map(f=>f.sounds.filter(([id])=>id===8382)),[[[8382,0]],[],[],[]])
  assert.deepEqual(frames.map(splats),[0,...Array(3).fill(tier ? 2 : 1)])
  assert(!frames.some(venomed)) // missed hits
}

// The two projectiles roll separately: a doubled roll would only ever take an even amount.
{
  const losses = []
  for (let seed=1; seed<=12; seed++) {
    const {arena,frame} = fight(1)
    let state = seed*7919, hp = frame.hp
    arena.math.random = () => (state = (Math.imul(1664525,state) + 1013904223) >>> 0) / 2**32
    for (let i=0; i<6; i++) {
      const next = arena.step()
      assert(!venomed(next)) // tier I never applies venom
      if (next.hp && next.hp<hp) losses.push(hp-next.hp)
      hp = next.hp
    }
  }
  assert(losses.some(loss=>loss%2) && losses.some(loss=>loss>36)) // 36 is the most one projectile deals
}

// The prayer up when an orb launches blocks both of its projectiles, and a blocked hit applies no venom.
{
  const {arena} = fight(2)
  arena.math.random = hit
  arena.send({prayer:RANGE})
  let frame = arena.step()
  while (!frame.shots.length) frame = arena.step({})
  const rest = [arena.step({prayer:MAGIC}),arena.step({prayer:MELEE}),arena.step(),arena.step()]
  assert.deepEqual([frame,...rest].map(f=>f.shots.length),[2,2,2,0,0])
  assert.deepEqual([rest.map(splats),rest.map(f=>f.hp),rest.some(venomed)],[[2,2,2,0],[99,99,99,99],false])
}

// Only the first orb's hits damage. Venom starts a tick later, then deals 6, 8, 10... up to 20.
function envenom() {
  const {arena} = fight(2)
  arena.math.random = hit
  let frame = arena.step()
  while (!frame.shots.length) frame = arena.step()
  arena.math.random = miss
  frame = arena.step()
  assert(frame.hp===93 && !venomed(frame))
  assert(venomed(frame = arena.step()))
  return {arena,frame}
}
{
  let {arena,frame} = envenom()
  arena.step({prayer:MAGIC}) // protection does not stop venom
  const losses = []
  let messages = 0
  const applied = frame.ticks
  while (frame.ticks<applied+271) {
    const hp = frame.hp
    if ((frame.ticks-applied)%30===10) {
      const slot = [17,18,19,20].find(slot=>inventory(frame,slot)>=6685 && inventory(frame,slot)<=6691)
      arena.send({eat:slot,item:inventory(frame,slot)})
    }
    frame = arena.step()
    messages += venomed(frame)
    if (frame.hp<hp-1) losses.push([frame.ticks,hp-frame.hp])
  }
  assert.deepEqual(losses,[6,8,10,12,14,16,18,20,20].map((damage,i)=>[applied+30*(i+1)+1,damage]))
  assert.equal(messages,0)
}

// The end of the wave cures it.
{
  let {arena,frame} = envenom()
  arena.math.random = () => 0.3 // the player hits, and only the magic orb could
  arena.send({prayer:MAGIC})
  arena.send({attack:frame.mobs[0].index})
  for (let i=0; frame.phase===2; i++) { assert(i<100); frame = arena.step() }
  assert.equal(frame.phase,3)
  arena.step()
  arena.math.random = miss
  arena.send({wave:1,aggressive:false,invocations:{mantimayhem:2}})
  let hp = 0
  do {
    frame = arena.step()
    assert(frame.hp>=hp)
    hp = frame.hp
  } while (frame.phase!==2 || frame.ticks<62)
}

console.log('Mantimayhem projectiles, rolls, prayer and venom passed')
