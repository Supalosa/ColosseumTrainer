const assert = require('node:assert/strict')
const MISS = 0.999 // this roll misses every attack and deals the most flare damage

function start(options, search='') {
  const arena = require('./worker-harness.cjs')('?desktop&waves'+search)
  arena.math.random = () => MISS
  arena.send(options)
  return arena
}
const flares = frame => frame.mobs.filter(mob=>mob.id===12826).map(({x,y})=>[x,y])
/** Step to the flares' first frame, checking the wave tick they arrive on. */
function arrive(arena, tick) {
  for (let i=0; i<20; i++) {
    const frame = arena.step()
    if (!flares(frame).length) continue
    assert.equal(frame.ticks,tick)
    return frame
  }
  assert.fail('No flares')
}

// Dec 25 recording, world tiles, keyed by ticks since the flares appeared. In order: north-west,
// north-east, south-west and south-east. Tier 1 rests on corners from 7 to 13; tier 2 never rests.
const PILLARS = {
  0:[[1819,3112],[1830,3112],[1819,3101],[1830,3101]],
  1:[[1818,3112],[1830,3113],[1819,3100],[1831,3101]],
  2:[[1818,3112],[1830,3113],[1819,3100],[1831,3101]],
  3:[[1817,3112],[1830,3114],[1819,3099],[1832,3101]],
  7:[[1815,3112],[1830,3116],[1819,3097],[1834,3101]]
}
const SOL = {
  0:[[1823,3108],[1826,3108],[1823,3105],[1826,3105]],
  1:[[1822,3108],[1826,3109],[1823,3104],[1827,3105]],
  7:[[1819,3108],[1826,3112],[1823,3101],[1830,3105]]
}
const pillarCorner = [[1815,3113],[1831,3116],[1818,3097],[1834,3100]]
const solCorner = [[1819,3109],[1827,3112],[1822,3101],[1830,3104]]
const nextCorner = [[1815,3116],[1834,3116],[1815,3097],[1834,3097]]
const TRACES = [
  [1,1,0,{...PILLARS,8:PILLARS[7],13:PILLARS[7],14:pillarCorner,20:nextCorner,26:nextCorner}],
  [1,2,0,{...PILLARS,8:PILLARS[7],9:pillarCorner,15:nextCorner,17:[[1816,3116],[1834,3115],[1815,3098],[1833,3097]]}],
  [12,1,3,{...SOL,13:SOL[7],14:solCorner}],
  [12,2,3,{...SOL,8:SOL[7],9:solCorner}],
  // Logged hits fit one tile a tick with a single tick's rest on each corner.
  [1,3,0,{0:PILLARS[0],1:PILLARS[1],2:PILLARS[3],4:PILLARS[7],5:PILLARS[7],6:pillarCorner,9:nextCorner,10:nextCorner,11:[[1816,3116],[1834,3115],[1815,3098],[1833,3097]]}],
  [12,3,3,{0:SOL[0],1:SOL[1],4:SOL[7],5:SOL[7],6:solCorner}]
]
for (const [wave,tier,tick,trace] of TRACES) {
  const arena = start({wave,invocations:{solarflare:tier}})
  let frame = arrive(arena,tick)
  for (let t=0; t<=26; t++) {
    if (trace[t]) assert.deepEqual(flares(frame),trace[t],`wave ${wave}, tier ${tier}, tick ${t}`)
    frame = arena.step()
  }
}

// The page's tier applies only when a Start names no invocations. There is no tier 4.
assert.deepEqual(flares(arrive(start({wave:1},'&solarFlare=2'),0)),PILLARS[0])
for (const arena of [start({wave:1}),start({wave:1,invocations:{}},'&solarFlare=2'),start({wave:1,invocations:{solarflare:4}})])
  for (let i=0; i<20; i++) assert.deepEqual(flares(arena.step()),[])

/** Hitpoints lost on each tick after the flares appear, for a player standing still. */
function standing(x, y, solarflare, ticks) {
  // The NPC is passive and far away, so only a flare can hurt.
  const arena = start({wave:11,aggressive:false,invocations:{solarflare},preconstructed:{player:{x:x-1798,y:3132-y},countdown:false,
    reinforcements:'none',npcs:[{type:'jaguar-warrior',x:33,y:28,attackPattern:null}]}})
  let frame
  do frame = arena.step(); while (frame.phase!==2)
  let {hp} = frame
  return Array.from({length:ticks},()=>{ const loss = Math.max(0,hp-(hp = arena.step().hp)); return loss })
}
const none = count => Array(count).fill(0)
// The north-west flare reaches 1817,3112 at tick 3 and leaves at 5. The recorded hits landed three ticks
// after the flare arrived (tick 3848, hit 3851). Arriving alone did not hurt: that takes a second tick together.
assert.deepEqual(standing(1817,3112,1,10),[...none(5),20,...none(4)])
assert.deepEqual(standing(1817,3112,2,10),[...none(5),20,...none(4)])
// Tier 3 passes in a tick, and still hurts.
assert.deepEqual(standing(1817,3112,3,10),[...none(3),20,...none(6)])
// It turns off a protection prayer the tick before the damage, and only at tier 3. Others stay on.
for (const tier of [2,3]) {
  const arena = start({wave:11,aggressive:false,invocations:{solarflare:tier},preconstructed:{player:{x:19,y:20},countdown:false,
    reinforcements:'none',npcs:[{type:'jaguar-warrior',x:33,y:28,attackPattern:null}]}})
  let frame
  do frame = arena.step(); while (frame.phase!==2)
  arena.send({prayer:23}) // Protect from Melee
  arena.send({prayer:18}) // Steel Skin
  const lit = ({player:p}) => p[17]<<24 | p[16]<<16 | p[19]<<8 | p[18]
  const shown = Array.from({length:8},() => { const next = arena.step(), loss = frame.hp-next.hp; frame = next; return [loss,lit(next)] })
  const hit = shown.findIndex(([loss]) => loss)
  const both = shown[0][1], others = both & ~(1<<14)
  assert(others && both!==others)
  assert.deepEqual(shown.map(([,on]) => on),shown.map((_,t) => tier===3 && t>=hit-1 ? others : both))
  if (tier===2) continue
  arena.send({prayer:23})
  arena.step()
  assert(lit(arena.step()) & 1<<14)
}
// Beside its path is safe on both sides, and diagonally off its corner.
for (const tier of [1,2,3])
  for (const [x,y] of [[1817,3111],[1814,3111],[1814,3112]])
    assert.deepEqual(standing(x,y,tier,20),none(20),`${x},${y} at tier ${tier}`)
assert.deepEqual(standing(1817,3112,0,20),none(20))

// The flares leave with the last NPC, and cannot hurt the player afterwards.
{
  const arena = start({wave:11,aggressive:false,invocations:{solarflare:1},preconstructed:{player:{x:20,y:21},countdown:false,
    reinforcements:'none',npcs:[{type:'jaguar-warrior',x:21,y:23,attackPattern:null}]}})
  arena.math.random = () => 0.3
  let frame
  do frame = arena.step(); while (frame.phase!==2)
  arena.send({attack:frame.mobs[0].index})
  for (let i=0; frame.phase===2; i++) {
    assert(i<100)
    assert.equal(flares(frame).length,4)
    frame = arena.step()
  }
  assert.deepEqual([frame.phase,flares(frame)],[3,[]])
  arena.send({target:[-7,-8]}) // 1815,3116: a corner where every flare rests in turn
  arena.step()
  let hp = frame.hp
  for (let i=0; i<60; i++) { const next = arena.step().hp; assert(next>=hp); hp = next }
}

console.log('Solar Flare paths, timing, damage and removal passed')
