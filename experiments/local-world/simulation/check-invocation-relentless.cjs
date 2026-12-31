const assert = require('node:assert/strict')
const ARCHER_SHOT = 9, SEER_SHOT = 130

/** Every accuracy and damage roll is `roll`. */
function start(roll, message) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => roll
  arena.send(message)
  let frame = arena.step()
  while (!frame.mobs.length) frame = arena.step()
  return {arena,frame}
}
const invocations = tier => tier ? {relentless:tier} : {}
const fight = (type,roll,tier,extra) => start(roll,{wave:4,invocations:{...invocations(tier),...extra},preconstructed:{
  player:{x:16,y:20},countdown:false,reinforcements:'none',
  npcs:[{type,x:['jaguar-warrior','minotaur'].includes(type) ? 17 : 21,y:20,attackPattern:type==='manticore' ? 'r' : null}]}})
/** Hitpoints lost on the first tick that costs any, or 0 after a few attacks. */
function firstLoss({arena,frame}) {
  for (let i=0; i<22; i++) {
    const next = arena.step()
    if (next.hp<frame.hp) return frame.hp-next.hp
  }
  return 0
}
const byTier = (type,roll) => [0,1,2,3].map(tier=>firstLoss(fight(type,roll,tier)))

// An accurate hit that rolls zero deals only the extra damage. A jaguar lands three hits at once.
for (const type of ['serpent-shaman','javelin-colossus','shockwave-colossus','minotaur','manticore'])
  assert.deepEqual(byTier(type,0),[0,1,3,6],type)
assert.deepEqual(byTier('jaguar-warrior',0),[0,3,9,18])
// It is added to the roll, rather than raising the maximum hit.
assert.deepEqual(byTier('serpent-shaman',0.3),[8,9,11,14])

// Rolls that only hit through less defence. Misses deal nothing. At tier III even the worst roll hits, for 48 + 6.
assert.deepEqual(byTier('javelin-colossus',0.45),[0,23,25,28])
assert.deepEqual(byTier('javelin-colossus',0.65),[0,0,34,37])
assert.deepEqual(byTier('javelin-colossus',0.999),[0,0,0,54])
assert.deepEqual(byTier('minotaur',0.999).map(Boolean),[false,false,false,true]) // melee
assert.deepEqual(byTier('serpent-shaman',0.999),[0,0,0,34]) // magic
// Tier III skips the accuracy check, which even no defence at all could fail.
assert.deepEqual(byTier('javelin-colossus',1-1e-9),[0,0,0,54])

// Protection still blocks all of it.
for (const [type,prayer] of [['serpent-shaman',21],['javelin-colossus',22],['minotaur',23]]) {
  const blocked = fight(type,0.3,3)
  blocked.arena.send({prayer})
  assert.equal(firstLoss(blocked),0,type)
}

// The Fremennik shots, whose maximum hits are fixed, land one tick after they launch.
for (const tier of [0,1,2,3]) {
  let {arena,frame} = start(0,{wave:1,invocations:invocations(tier)})
  const extra = [0,1,3,6][tier], seen = new Set()
  for (let i=0; i<25; i++) { // tier III would kill the player soon after
    const shots = frame.shots.filter(shot=>[ARCHER_SHOT,SEER_SHOT].includes(shot.id))
    const next = arena.step()
    if (shots.length) assert(frame.hp-next.hp>=extra)
    if (!tier) assert.equal(next.hp,99)
    shots.forEach(shot=>seen.add(shot.id))
    frame = next
  }
  assert.equal(seen.size,2)
}

// The uncapped damage includes the extra: every hit of 8 + 6 drains 6 prayer points, even one that takes fewer Hitpoints.
{
  let {arena,frame} = fight('serpent-shaman',0.3,3,{blasphemy:3})
  const hits = []
  while (frame.hp) {
    const next = arena.step()
    if (next.hp<frame.hp) hits.push([frame.hp-next.hp,(-frame.player[13]&255)-(-next.player[13]&255)])
    frame = next
  }
  assert.deepEqual(hits,[...Array(7).fill([14,6]),[1,6]])
}

// Sol's slam has its own damage roll, 20 + floor(0.3 x 25), and always lands on a player who stands still.
assert.deepEqual([0,1,2,3].map(tier=>firstLoss(start(0.3,{wave:12,invocations:invocations(tier)}))),[27,28,30,33])

console.log('Relentless extra damage, ignored defence, misses, protection and overkill passed')
