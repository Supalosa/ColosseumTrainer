const assert = require('node:assert/strict')
const create = () => require('./worker-harness.cjs')('?desktop&waves')
const prayer = frame => -frame.player[13]&255

// Only the four supported spell components have effects. A summon uses
// prayer but leaves all 28 inventory slots untouched.
{
  const {initial,step} = create()
  assert.deepEqual(step({spell:194}).spells,initial.spells)
  const cast = step({spell:195})
  assert.deepEqual([cast.spot,cast.spells.cooldown,prayer(cast)],[1873,17,93])
  assert.equal(cast.xp.magic,initial.xp.magic+88)
  assert.deepEqual(cast.sounds,[[5063,0]])
  assert.deepEqual(cast.player.subarray(20,112),initial.player.subarray(20,112))
  assert.equal(step({spell:196}).spells.result,3)
  for(let i=2;i<=16;i++) {
    const frame = step()
    assert.equal(frame.spells.duration,i<5 ? 0 : 202-i)
    assert.equal(frame.mobs[0].id,10880)
  }
  const replacement = step({spell:196})
  assert.deepEqual(replacement.mobs.map(m=>m.id),[10883])
  assert.deepEqual(replacement.sounds,[[5048,0],[5054,0]])
  for(let i=1;i<202;i++) step()
  const expired = step()
  assert.deepEqual(expired.mobs,[])
  assert.deepEqual(expired.sounds,[[5054,0]])
}

{
  const {initial,step} = create()
  const cast = step({spell:188})
  assert.deepEqual([cast.spot,cast.xp.magic-initial.xp.magic,cast.spells.deathCooldown],[3288,90,100])
  assert.deepEqual(cast.sounds,[[5034,0]])
  assert.equal(step({spell:188}).spells.result,5)
  for(let i=2;i<100;i++) assert.equal(step().spells.charges,2)
  const expired = step()
  assert.deepEqual(expired.sounds,[[5056,0]])
  assert.deepEqual(expired.spells,initial.spells)
}

// Spend half a special bar on claws and kill two different targets.
// Thralls remain outside the attackable roster even during wave setup.
for (const [spell,id,animation,projectile] of [
  [195,10880,11101,1907],[196,10883,13672,1906],[197,10886,13681,null]
]) {
  const {send,step,math,initial} = create()
  math.random = () => 0.4
  send({equip:16,item:13652})
  send({special:true})
  send({wave:1,aggressive:false})
  const summoned = step({spell})
  assert.equal(summoned.mobs[0].id,id)
  assert.equal(summoned.mobs[0].animation,13683+spell-195)
  let frame = step({spell:188})
  const energy = []
  let attacked = false
  for(let i=2;i<28;i++) {
    const target = frame.mobs.find(m=>m.hp>0)
    if(target) send({attack:target.index})
    frame = step()
    if(frame.sounds.some(([s])=>s===5047)) energy.push([frame.special,frame.spells.charges])
    const thrall = frame.mobs.find(m=>m.id===id)
    if(thrall.animation===animation) {
      attacked = true
      if(projectile) {
        const shot = frame.shots.find(s=>s.id===projectile)
        assert.deepEqual([shot.source,shot.target,shot.delay],[65535,thrall.facing-1,15])
      }
    }
  }
  assert(attacked)
  assert.deepEqual(energy,[[65,1],[80,0]])
  assert.equal(step({spell:188}).spells.result,5)
  const reset = step({wave:1,setup:true})
  assert.deepEqual(reset.spells,initial.spells)
  assert.deepEqual(reset.mobs,[])
}
// Target slot 2 with two weapons that also hit slot 3. Check the
// actual hidden Venator rolls and the multi-target Thrust in the bundle.
for (const [equip,item] of [[0,27610],[27,34715]]) {
  const {send,step,math} = create()
  math.random = () => 0.4
  send({spell:195})
  send({equip,item})
  send({wave:1,aggressive:false})
  for (let i=0;i<6;i++) step()
  send({attack:2})
  const frames = Array.from({length:5},()=>step())
  // The Seer has just crossed into the chunk to the east, so it is hit first. The Archer and
  // Berserker still share their spawn chunk, so the higher index (2) is hit next.
  if (equip===0) assert.deepEqual(frames[0].shots.map(s=>s.target),[2,3,2])
  else assert.deepEqual(frames[3].mobs.filter(m=>m.hits.length).map(m=>m.index),[2,3])
  assert.equal(frames.flatMap(f=>f.shots).find(s=>s.id===1907).target,equip===0 ? 2 : 3)
}

// A thrall lives through a clear, can be cast after one, and follows into the next wave.
for (const early of [true,false]) {
  const {send,step,math} = create()
  math.random = () => 0.4
  send({wave:1,preconstructed:{player:{x:17,y:24},countdown:false,reinforcements:'none',
    npcs:[{type:'serpent-shaman',x:19,y:24,attackPattern:null}]}})
  let frame = step()
  while(!frame.mobs.length) frame = step()
  const target = frame.mobs[0].index
  send({prayer:21}) // Protect from Magic
  if(early) step({spell:195})
  send({attack:target})
  for(let i=0;i<60 && frame.phase!==3;i++) frame = step()
  assert.equal(frame.phase,3)
  if(!early) frame = step({spell:195})
  assert.deepEqual(frame.mobs.map(m=>m.id),[10880])
  for(let i=0;i<6;i++) frame = step()
  const {duration} = frame.spells
  assert(duration>100)
  send({wave:2,aggressive:false})
  let ticks = 0
  do { frame = step(); ticks++ } while(frame.phase!==2)
  assert.equal(frame.spells.duration,duration-ticks)
  send({attack:frame.mobs[0].index})
  let attacked = false
  for(let i=0;i<20;i++) attacked ||= step().mobs.find(m=>m.id===10880).animation===11101
  assert(attacked)
}

console.log('Arceuus casts, replacement, expiry, attacks, Death Charge and reset passed')
