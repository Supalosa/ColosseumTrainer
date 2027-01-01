const assert = require('node:assert/strict')
const TOTEM = 12825, PROJECTILE = 2687, SMOKE = 86

/** Fight one Serpent Shaman until a hit takes it to half health or less. */
function halved(invocations) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => 0.3
  arena.send({prayer:21}) // Protect from Magic
  arena.send({wave:11,invocations,preconstructed:{player:{x:22,y:24},countdown:false,reinforcements:'none',
    npcs:[{type:'serpent-shaman',x:25,y:24,attackPattern:null}]}})
  let frame = arena.step()
  while (!frame.mobs.length) frame = arena.step()
  const {index} = frame.mobs[0]
  arena.send({attack:index})
  for (let i=0; enemy(frame).hp*2 > enemy(frame).maxHp; i++) {
    assert(i<60)
    assert(!totem(frame))
    frame = arena.step()
  }
  assert(enemy(frame).hp > 0)
  return {arena,frame,index}
}
const totem = frame => frame.mobs.find(mob=>mob.id===TOTEM)
const enemy = frame => frame.mobs.find(mob=>mob.id!==TOTEM)
/** Kill the enemy and return the ticks from its death to the end of the wave. */
function finish(arena,index) {
  arena.send({attack:index})
  let frame, dead = 0
  for (let i=0; ; i++) {
    assert(i<200)
    frame = arena.step()
    if (frame.phase===3) return dead
    if (enemy(frame).hp===0) { dead++; assert(!totem(frame)) }
  }
}

// Without Totemic nothing joins the enemy and it never heals.
let controlEnd
{
  const {arena,frame,index} = halved({})
  assert(!totem(frame))
  arena.send({target:[-2,-4]})
  let {hp} = enemy(frame)
  for (let i=0; i<15; i++) {
    const next = arena.step()
    assert(!totem(next))
    assert(enemy(next).hp<=hp)
    hp = enemy(next).hp
  }
  controlEnd = finish(arena,index)
}

// With it, a totem appears on that very tick, off the south-west corner, with its smoke.
{
  const {arena,frame,index} = halved({totemic:1})
  const {x,y,hp,maxHp} = totem(frame), target = enemy(frame)
  assert.deepEqual([x,y,hp,maxHp],[target.x-1,target.y-1,1,1])
  assert.deepEqual(frame.effects.filter(([kind])=>kind==='tileGraphic'),[['tileGraphic',SMOKE,x,y,0,0]])

  // Left alone, it heals 30% every seven ticks until the enemy is at full health. The first heal starts after the five recorded idle ticks.
  arena.send({target:[-2,-4]})
  const casts = [], heals = []
  let last = target.hp
  for (let tick=1; tick<=22; tick++) {
    const next = arena.step()
    assert.deepEqual([totem(next).x,totem(next).y],[x,y])
    const {hp,hits,healed} = enemy(next)
    assert.equal(healed,hp-last+hits.reduce((sum,hit)=>sum+hit,0))
    if (next.shots.some(shot=>shot.id===PROJECTILE && shot.source===totem(next).index && shot.target===index)) casts.push(tick)
    if (healed) {
      heals.push(tick)
      assert.equal(healed,Math.min(37,target.maxHp-(hp-healed))) // 30% of 125
    }
    last = hp
  }
  assert.deepEqual(casts,[6,13])
  assert.deepEqual(heals,[8,15])
  assert.equal(last,target.maxHp)

  // A roll that misses anything else still destroys it. It leaves three ticks later.
  arena.math.random = () => 0.999
  arena.send({attack:totem(frame).index})
  let next = arena.step()
  for (let i=0; !totem(next).hits.length; i++) { assert(i<15); next = arena.step() }
  assert.deepEqual([totem(next).hp,totem(next).hits.reduce((sum,hit)=>sum+hit,0)],[0,1])
  assert.deepEqual([1,2,3].map(()=>Boolean(totem(next = arena.step()))),[true,true,false])
  arena.math.random = () => 0.3
  assert.equal(finish(arena,index),controlEnd)
}

/** Attack the totem after a delay. Every other roll misses. Returns the ticks of its casts, death and heals. */
function destroy(delay) {
  const {arena,frame} = halved({totemic:1})
  arena.math.random = () => 0.999
  const casts = [], heals = []
  let last = enemy(frame).hp, dead = 0, next = frame
  for (let tick=1; !dead || tick<=dead+4; tick++) {
    assert(tick<40)
    if (tick===delay) arena.send({attack:totem(next).index})
    next = arena.step()
    if (next.shots.some(shot=>shot.id===PROJECTILE)) casts.push(tick)
    const {hp,hits} = enemy(next)
    if (hp+hits.reduce((sum,hit)=>sum+hit,0)>last) heals.push(tick)
    last = hp
    if (!dead && totem(next)?.hp===0) dead = tick
  }
  return {arena,frame:next,casts,heals,dead}
}

// Destroying it stops a heal already in flight.
{
  const runs = Array.from({length:8},(_,i)=>destroy(i+1))
  const inFlight = runs.filter(({casts,dead})=>casts.length && dead>casts.at(-1) && dead<=casts.at(-1)+2)
  assert(inFlight.length)
  for (const {casts,heals} of inFlight) assert.equal(heals.length,casts.length-1)
}

// It returns 200 ticks after it was destroyed, while the enemy is still at half health.
{
  let {arena,frame} = destroy(1)
  for (let i=5; i<200; i++) { frame = arena.step(); assert(!totem(frame)) }
  assert(totem(arena.step()))
}

// A totem left standing goes when its enemy dies and does not hold the wave open.
{
  const {arena,index} = halved({totemic:1})
  let roll = 0
  arena.math.random = () => roll++%2 ? 0.95 : 0 // hit hard enough to outpace its healing
  assert.equal(finish(arena,index),controlEnd)
}

// Sol Heredit's totem heals 75. Setting him back a phase removes it, or the wait for its return.
for (const destroyed of [false,true]) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  const sol = frame => frame.mobs.find(mob=>mob.id===12821)
  arena.math.random = () => 0.3
  arena.send({wave:12,invocations:{totemic:1}})
  let frame
  do frame = arena.step(); while (frame.phase!==2)
  arena.send({solPhase:3})
  frame = arena.step()
  assert(totem(frame))
  if (destroyed) {
    arena.send({attack:totem(frame).index})
    for (let i=0; totem(frame); i++) { assert(i<20); frame = arena.step() }
  } else {
    for (let i=0; !sol(frame).healed; i++) { assert(i<12); frame = arena.step() }
    assert.deepEqual([sol(frame).hp,sol(frame).healed],[824,75])
  }
  arena.send({solPhase:0})
  frame = arena.step()
  assert.deepEqual([sol(frame).hp,totem(frame)],[1500,undefined])
  arena.send({solPhase:3})
  assert(totem(arena.step()))
}

console.log('Totem arrival, healing, destruction and removal passed')
