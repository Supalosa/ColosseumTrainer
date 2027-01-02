const assert = require('node:assert/strict')
for (const [value,expected] of [['1',1],['12',12],['-1',10],['13',10],['1.5',10],['bad',10]]) {
  const recovery = require('./worker-harness.cjs')('?desktop&waves&setupWave='+value)
  assert.equal(recovery.initial.wave,expected)
  assert.equal(recovery.initial.phase,0)
  assert.equal(recovery.step().wave,expected)
  assert.equal(recovery.step().mobs.length,0)
}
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
  29801,28951,27235,27241,13652,6685,6685,6685,6685,3024,3024,3024,23685,23733,30875,34715
])

// Equipping the two-handed weapon returns both pieces of melee gear.
{
  const world = require('./worker-harness.cjs')('?desktop&waves')
  world.step({equip:5,item:22322})
  const melee = world.step({equip:8,item:23995})
  assert.deepEqual([equipment(melee,3),equipment(melee,5)],[23995,22322])
  const wield = world.step({equip:27,item:34715})
  assert.deepEqual([equipment(wield,3),equipment(wield,5)],[34715,-1])
  assert.deepEqual([inventory(wield,27),inventory(wield,8)],[23995,22322])
}

// Supplies dropped on the setup screen stay on their tiles through the wave
// and can be taken back. A restart restores the floor and the inventory as
// they were at the start, so no item or dose is lost or duplicated.
{
  const world = require('./worker-harness.cjs')('?desktop&waves')
  const floor = frame => frame.items.map(({id,x,y})=>[id,x,y])
  const slots = frame => Array.from({length:28},(_,i)=>inventory(frame,i))
  const doses = ids => ids.filter(id=>id>=3024 && id<=3030).reduce((sum,id)=>sum+4-(id-3024)/2,0)
  assert.equal(inventory(world.step({eat:21,item:3024}),21),3026)
  world.send({drop:21,item:3026})
  world.send({drop:22,item:3026}) // stale item ID
  const dropped = world.step({drop:22,item:3024})
  assert.deepEqual(floor(dropped),[[3026,1815,3108],[3024,1815,3108]])
  assert.deepEqual([inventory(dropped,21),inventory(dropped,22)],[-1,-1])
  for (let i=0, walked=world.step({target:[2,-5]}); walked.player[112]; i++) {
    assert(i<10)
    walked = world.step()
  }
  const setup = world.step({drop:17,item:6685})
  const placed = [[3026,1815,3108],[3024,1815,3108],[6685,1824,3113]]
  assert.deepEqual(floor(setup),placed)
  assert.equal(doses([...slots(setup),...setup.items.map(i=>i.id)]),11)
  world.send({wave:1,aggressive:false})
  let state
  for (let i=0; i<6; i++) state = world.step()
  assert.equal(state.phase,2)
  assert.deepEqual(floor(state),placed)
  world.send({take:[-7,0],item:3026})
  for (let i=0; inventory(state,17)!==3026; i++) { assert(i<15); state = world.step() }
  assert.deepEqual(floor(state),placed.slice(1))
  // Fill the two free slots. Take then leaves the item on the floor.
  world.send({unequip:0,item:26382})
  world.send({unequip:1,item:21295})
  world.send({take:[-7,0],item:3024})
  for (let i=0; i<3; i++) state = world.step()
  assert(!slots(state).includes(-1))
  assert.deepEqual(floor(state),placed.slice(1))
  const restart = world.step({wave:1,setup:true})
  assert.deepEqual(slots(restart),slots(setup))
  assert.equal(equipment(restart,0),26382)
  assert.deepEqual(floor(restart),placed)
}

// Taking one of several identical drops leaves the rest. A Take underfoot
// stops the player, and a gear switch cancels a Take without stopping the run.
{
  const world = require('./worker-harness.cjs')('?desktop&waves')
  const floor = frame => frame.items.map(({id,x,y})=>[id,x,y])
  const brew = [6685,1815,3108]
  for (const drop of [17,18,19]) world.send({drop,item:6685})
  assert.deepEqual(floor(world.step()),[brew,brew,brew])
  world.send({target:[2,-5]})
  assert.deepEqual(floor(world.step({take:[-7,0],item:6685})),[brew,brew])
  for (let i=0; i<3; i++) world.step()
  // Each dropped restore marks the player's tile.
  assert.deepEqual(floor(world.step({drop:21,item:3024})),[brew,brew,[3024,1815,3108]])
  world.send({target:[-3,0]})
  for (let i=0; i<3; i++) world.step()
  world.send({take:[-7,0],item:6685})
  world.send({equip:8,item:23995})
  for (let i=0; i<3; i++) world.step()
  assert.deepEqual(floor(world.step({drop:22,item:3024})),[brew,brew,[3024,1815,3108],[3024,1815,3108]])
}

// A preconstructed wave spawns its own NPCs where it places them, after
// moving the player to its tile, instead of the selected wave's lineup.
{
  const world = require('./worker-harness.cjs')('?desktop&waves')
  world.send({wave:4,preconstructed:{player:{x:16,y:20},countdown:false,npcs:[
    {type:'manticore',x:21,y:20,attackPattern:'m'},
    {type:'serpent-shaman',x:24,y:20,attackPattern:null},
    {type:'javelin-colossus',x:21,y:17,attackPattern:null},
  ]}})
  let frame = world.step()
  assert.deepEqual([frame.phase,frame.mobs.length],[1,0])
  frame = world.step()
  assert.equal(frame.phase,2)
  assert.deepEqual(frame.mobs.map(m=>[m.id,m.x,m.y]),[[12818,1819,3112],[12811,1822,3112],[12817,1819,3115]])
  // Uncharged manticores keep their tiles and show no orbs until they pick an
  // order, as in a regular wave. Charged ones show all three on the next tick.
  const orbs = attackPattern => {
    const world = require('./worker-harness.cjs')('?desktop&waves')
    world.math.random = () => 0.999
    world.send({prayer:21})
    world.send({wave:10,preconstructed:{player:null,countdown:true,reinforcements:'none',npcs:[
      {type:'manticore',x:27,y:18,attackPattern}, {type:'manticore',x:23,y:23,attackPattern}]}})
    let frame = world.step()
    while (!frame.mobs.length) frame = world.step()
    const pair = () => frame.mobs.filter(m=>m.id===12818)
    assert.deepEqual(pair().map(m=>[m.x,m.y]),[[1825,3114],[1821,3109]])
    assert.equal(frame.mobs.length,5) // and the warband
    const first = [null,null]
    for (let tick=0; first.includes(null) && tick<30; tick++, frame = world.step())
      pair().forEach((m,i) => { if (first[i]===null && m.orbs.some(id=>id>0)) first[i] = [tick,m.orbs.filter(id=>id>0).length] })
    return first
  }
  assert.deepEqual(orbs('u'),[[8,1],[8,1]])
  assert.deepEqual(orbs('ur'),[[15,1],[15,1]])
  assert.deepEqual(orbs('r'),[[1,3],[1,3]])
  // An invalid one starts the selected wave rather than a broken spawn.
  const fallback = require('./worker-harness.cjs')('?desktop&waves')
  fallback.send({wave:1,preconstructed:{player:null,countdown:false,npcs:[{type:'dragon',x:21,y:20,attackPattern:null}]}})
  for (let i=0; i<5; i++) fallback.step()
  assert.deepEqual(fallback.step().mobs.map(m=>m.id).sort(),[12811,12814,12815,12816])
  // A wave-start layout names its wave, whose reinforcements follow: a lone
  // shaman opens wave 1, so a jaguar joins after the usual delay even with
  // wave 10 selected. A mid-fight snapshot gets none unless it names some.
  // Protect from Magic and missed rolls keep the player alive meanwhile.
  const joins = (preconstructed, expected) => {
    const world = require('./worker-harness.cjs')('?desktop&waves')
    world.math.random = () => 0.999
    world.send({prayer:21})
    world.send({wave:10,preconstructed:{player:null,
      npcs:[{type:'serpent-shaman',x:24,y:20,attackPattern:null}],...preconstructed}})
    let frame = world.step(), ticks = 0
    while (!frame.mobs.length) frame = world.step()
    const spawned = frame.mobs.length
    while (frame.mobs.length === spawned && ticks < 80) { ticks++; frame = world.step() }
    assert.deepEqual([ticks,frame.mobs.map(m=>m.id).filter(id=>id===12810)],expected)
  }
  joins({countdown:true},[66,[12810]])
  joins({countdown:false},[80,[]])
  joins({countdown:false,reinforcements:'jaguar'},[66,[12810]])
}

// NPCs with a tick of their own join then, on their own tiles.
{
  const world = require('./worker-harness.cjs')('?desktop&waves')
  const start = npcs => world.send({wave:10,preconstructed:{player:{x:17,y:24},countdown:false,reinforcements:'none',npcs}})
  start([{type:'serpent-shaman',x:24,y:20,attackPattern:null},{type:'minotaur',x:30,y:30,attackPattern:null,spawnTick:7},{type:'jaguar-warrior',x:38,y:13,attackPattern:null,spawnTick:3}])
  const arrivals = []
  let frame = world.step()
  for (let i=0; i<12; i++) {
    frame = world.step()
    assert.equal(frame.phase,2)
    for (const {id,x,y} of frame.mobs) if (!arrivals.some(([other]) => other === id)) arrivals.push([id,frame.ticks,x-1798,3132-y])
  }
  assert.deepEqual(arrivals.slice(1),[[12810,3,38,13],[12812,7,30,30]])
  // A tick that is no count of ticks makes the layout invalid, which starts the selected wave. So does nobody at the start.
  for (const spawnTick of [-1,1.5,1001,'3',3]) {
    world.step({wave:1,setup:true})
    world.send({wave:1,preconstructed:{player:null,countdown:false,npcs:[{type:'minotaur',x:30,y:30,attackPattern:null,spawnTick}]}})
    do frame = world.step(); while (!frame.mobs.length)
    assert(frame.mobs.some(({id}) => id === 12811),String(spawnTick))
  }
}

// Reinforcements come 66 ticks after the first NPCs, the 67th tick counting theirs. A wave whose last
// NPC has left before then is cleared without them. One that is dead but still there does not count.
for (const [name,roll,start] of [
  ['ordinary',0.52,{wave:1}],
  ['named',0.5,{wave:10,preconstructed:{player:null,countdown:true,fremenniks:false,reinforcements:'jaguar',
    npcs:[{type:'serpent-shaman',x:24,y:20,attackPattern:null}]}}],
  ['scheduled',0.5,{wave:10,preconstructed:{player:null,countdown:true,fremenniks:false,reinforcements:'none',randomReinforcements:true,
    npcs:[{type:'serpent-shaman',x:24,y:20,attackPattern:null},{type:'jaguar-warrior',x:25,y:40,attackPattern:null,spawnTick:66}]}}],
]) {
  // Leave the last NPC one hit from death, then finish it from a given tick. Everything misses until the player attacks.
  const finish = from => {
    const world = require('./worker-harness.cjs')('?desktop&waves')
    let target = null
    world.math.random = () => target === null ? 0.999 : roll
    world.send({prayer:21})
    world.send(start)
    let frame = world.step(), elapsed = 0, killed, left, arrived
    while (!frame.mobs.length) frame = world.step()
    const first = frame.mobs.map(m=>m.index)
    while (elapsed<150) {
      const alive = frame.mobs.filter(m=>first.includes(m.index) && m.hp>0)
      const attack = alive.length && (alive.length>1 || alive[0].hp>44 || elapsed>=from) ? alive[0].index : null
      if (attack !== null && attack !== target) world.send({attack})
      else if (attack === null && target !== null && alive.length) world.send({target:[-7,0]})
      target = attack
      frame = world.step()
      elapsed++
      assert.notEqual(frame.phase,4)
      const there = frame.mobs.filter(m=>first.includes(m.index))
      if (!there.some(m=>m.hp>0)) killed ??= elapsed
      if (!there.length) left ??= elapsed
      if (frame.mobs.some(m=>m.id===12810)) arrived ??= elapsed
      if (left === elapsed) assert.equal(frame.phase,arrived ? 2 : 3,`${name} ${left}`)
    }
    return [killed,left,arrived]
  }
  assert.deepEqual([56,57,58].map(finish),[[62,65,undefined],[63,66,66],[64,67,66]],name)
}

// Random reinforcements come in at the gate away from the player, in columns that differ between runs.
{
  const gates = player => {
    const seen = []
    for (let run=0; run<12; run++) {
      const world = require('./worker-harness.cjs')('?desktop&waves&seed='+run)
      world.send({wave:10,preconstructed:{player,countdown:false,reinforcements:'none',randomReinforcements:true,npcs:[
        {type:'javelin-colossus',x:24,y:20,attackPattern:null},{type:'serpent-shaman',x:30,y:30,attackPattern:null,spawnTick:2},{type:'minotaur',x:30,y:30,attackPattern:null,spawnTick:2}]}})
      let frame = world.step()
      while (frame.mobs.length < 2) frame = world.step()
      assert.equal(frame.ticks,2)
      const late = frame.mobs.slice(1)
      assert.deepEqual(late.map(({id}) => id),[12812,12811])
      seen.push(late.map(({x,y}) => [x-1798,3132-y]))
    }
    const tiles = seen.flat()
    assert(seen.every(([a,b]) => a[0] !== b[0]))
    assert.deepEqual([...new Set(tiles.map(([x]) => x))].sort(),[25,26,27])
    return [...new Set(tiles.map(([,y]) => y))]
  }
  assert.deepEqual(gates({x:17,y:26}),[12])
  assert.deepEqual(gates({x:17,y:27}),[40])
}

// A countdown wave has the Fremennik warband, and Quartet's fourth member with it, unless it says otherwise.
for (const [fremenniks,expected] of [[undefined,5],[true,5],[false,1]]) {
  const world = require('./worker-harness.cjs')('?desktop&waves')
  world.send({wave:10,invocations:{quartet:1},preconstructed:{player:null,countdown:true,reinforcements:'none',fremenniks,npcs:[{type:'manticore',x:27,y:18,attackPattern:null}]}})
  let frame = world.step()
  while (!frame.mobs.length) frame = world.step()
  assert.equal(frame.mobs.length,expected,String(fremenniks))
  assert(frame.mobs.some(({id}) => id === 12818))
}

// The first style set for a wave is every manticore's, and they charge no later for it.
for (const [first,roll,orb] of [['r',0.999,2683],['m',0,2681],[undefined,0.999,2681]]) {
  const world = require('./worker-harness.cjs')('?desktop&waves')
  world.math.random = () => roll
  world.send({prayer:21})
  world.send({wave:10,preconstructed:{player:null,countdown:true,reinforcements:'none',manticoreFirst:first,npcs:[
    {type:'manticore',x:27,y:18,attackPattern:null},{type:'manticore',x:23,y:23,attackPattern:'u'}]}})
  let frame = world.step(), ticks = 0
  while (!frame.mobs.length) frame = world.step()
  const lit = () => frame.mobs.filter(({id}) => id === 12818).map(({orbs}) => orbs.filter(id => id > 0))
  while (lit().some(orbs => !orbs.length) && ticks < 30) { ticks++; frame = world.step() }
  assert.deepEqual([ticks,lit()],[8,[[orb],[orb]]],String(first))
}

// Thrust through two Fremenniks with the third just off the line.
{
  const world = require('./worker-harness.cjs')('?desktop&waves')
  world.math.random = () => 0.4
  const wield = world.step({equip:27,item:34715})
  assert.deepEqual([equipment(wield,3),inventory(wield,27)],[34715,27275])
  assert.deepEqual(wield.sounds,[[2247,0]])
  const appearance = Buffer.from(wield.player.subarray(117,117+wield.player[116])).reverse().map(b=>b-128)
  assert.ok(appearance.includes(Buffer.from('3b163b173b173b183b173b173b19','hex')))
  world.send({equip:9,item:22981})
  world.send({equip:12,item:29801})
  world.step({prayer:35})
  world.send({wave:1,aggressive:false})
  const start = Array.from({length:6},()=>world.step()).pop()
  world.send({attack:start.mobs[1].index})
  const frames = Array.from({length:8},()=>world.step())
  assert.deepEqual(frames.flatMap((f,i)=>f.spot===4425 ? [i] : []),[2,7])
  assert.deepEqual(frames[2].sounds,[[12655,30],[12654,26],[12657,11]])
  assert.deepEqual(frames[3].mobs.map(m=>m.hits.length),[0,1,1,0])
  const damage = frames[3].mobs[1].damage + frames[3].mobs[2].damage
  // Zeal with 118 Strength and +106 gear strength gives a one-tile max
  // of 43. The guaranteed max hit and the normal 0.4 roll land together.
  assert.deepEqual(frames[3].mobs.map(m=>m.hits),[[],[43],[17],[]])
  assert.deepEqual(frames[3].mobs.map(m=>m.maxHits),[[],[true],[false],[]])
  assert.equal(frames[2].xp.strength-start.xp.strength,damage*4*1.125)
  assert.equal(frames[2].xp.hitpoint-start.xp.hitpoint,90)
}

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
assert.equal(inventory(setup,27),34715)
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
  assert.deepEqual(frame.mobs,passive.mobs.map(m=>({...m,animation:-1})))
  assert.equal(frame.shots.length,0)
}

// A Start can choose which NPCs take the south spawns. The rest avoid them.
{
  const south = m => m.x === 1821 && m.y === 3103 || m.x === 1824 && m.y === 3099
  for (const [southSpawns, ids] of [
    [['shockwave-colossus'],[12819]],
    [['manticore','manticore'],[12818,12818]],
    [['shockwave-colossus','javelin-colossus'],[12817,12819]],
  ]) for (let attempt=0; attempt<20; attempt++) {
    const world = require('./worker-harness.cjs')('?desktop&waves')
    world.send({wave:11,aggressive:false,southSpawns})
    let state
    for (let i=0; i<6; i++) state = world.step()
    assert.deepEqual(state.mobs.filter(south).map(m=>m.id).sort(),ids)
  }
}

// XP is sent on the attack roll. Impact, boosts, and resetting the
// encounter must neither repeat the award nor reset session progress.
for (const [slot,item,delay,expected] of [
  [null,27275,1,{magic:70,defence:52,hitpoint:70}],
  [0,27610,1,{range:174,hitpoint:58}],
  [2,22325,4,{strength:61,hitpoint:20}]
]) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => 0.4
  arena.send({wave:1,aggressive:false})
  for (let i=0; i<5; i++) arena.step()
  const target = arena.step().mobs[0]
  if (slot!==null) arena.send({equip:slot,item})
  arena.send({attack:target.index})
  for (let i=1; i<delay; i++) assert.deepEqual(arena.step().xp,initial.xp)
  const launch = arena.step()
  assert.equal(launch.mobs[0].damage,-1)
  if (slot===2) assert.deepEqual(launch.sounds,[[2524,0]])
  for (const [skill,xp] of Object.entries(initial.xp)) {
    assert.equal(xp,13034431)
    assert.equal(launch.xp[skill],xp+(expected[skill] ?? 0))
  }
  assert.deepEqual(arena.step().xp,launch.xp)
  if (slot===0) {
    // The Berserker hit (12) gets 10%, the Seer (19) and Archer (8) hits get
    // 12.5%. Preserve the fractional XP between volleys.
    arena.step()
    arena.step()
    assert.equal(arena.step().xp.hitpoint,initial.xp.hitpoint+116)
  }
  const reset = arena.step({wave:1,setup:true})
  if (slot!==0) assert.deepEqual(reset.xp,launch.xp)
  assert.deepEqual(arena.step({eat:17,item:6685}).xp,reset.xp)
}

// Check the XP that the plugin receives against the following tick's
// actual hitsplats. One Scythe sound per swing, including repeat swings.
{
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => 0.61
  arena.send({wave:12})
  for (let i=0;i<5;i++) arena.step()
  const spawn = arena.step()
  arena.send({equip:2,item:22325})
  arena.send({attack:spawn.mobs[0].index})
  let last = spawn
  for (let tick=1;tick<=8;tick++) {
    const frame = arena.step()
    const swing = tick===2 || tick===7
    assert.deepEqual(frame.sounds.filter(([id])=>id===2524),swing ? [[2524,0]] : [])
    if (swing) {
      const hp = frame.xp.hitpoint-last.xp.hitpoint
      assert.equal(Math.round(hp*0.75/1.85),39)
      assert.equal(frame.xp.strength-spawn.xp.strength,tick===2 ? 288 : 577)
    } else assert.deepEqual(frame.xp,last.xp)
    if (tick===3 || tick===8) assert.deepEqual(frame.mobs[0].hits,[22,11,6])
    last=frame
  }
}

// Fix the formation and roll misses so every wave reaches reinforcements.
math.random = () => 0.999
const miss = step({attack:start(12).mobs[0].index})
assert.equal(miss.shots.length,1)
assert.deepEqual(miss.xp,initial.xp)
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
assert.deepEqual(shot.shots.map(s=>[s.id,s.delay,s.end]),[[2291,31,58],[2007,58,73],[2007,73,88]])
assert.equal(shot.shots[0].target,bowTarget.index)
assert.equal(shot.shots[1].source,bowTarget.index)
assert.equal(shot.shots[2].source,shot.shots[1].target)
assert.deepEqual(shot.sounds,[[6797,0],[6672,0],[6735,0]])
const hitTargets = frame => frame.mobs.filter(m=>m.hits.length).map(m=>m.index).sort()
assert.deepEqual(hitTargets(step()),[])
assert.deepEqual(hitTargets(step()),[shot.shots[0].target,shot.shots[1].target].sort())
assert.deepEqual(hitTargets(step()),[shot.shots[2].target])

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
  [9,12814], [130,12815], [1459,shaman], [2673,javelin], [2520,shockwave],
  [1446,javelin], [2674,javelin], [2265,javelin],
  [2681,manticore], [2683,manticore], [2685,manticore]
])
const seenShots = new Set()
const charges = new Set()
for (const [i,composition] of compositions.entries()) {
  const {mobs} = start(i+1)
  const specials = new Map()
  assert.deepEqual(mobs.map(m=>m.id),[...warband,...composition])
  assert(mobs.every(m=>m.hp===m.maxHp && m.hp>0))
  assert(mobs.filter(m=>warband.includes(m.id) || m.id===shaman).every(m=>m.animation===10861))
  assert.equal(new Set(mobs.map(m=>m.index)).size,mobs.length)
  // The warband holds still for one tick, then runs. The others move at once.
  const tile = m => [m.x,m.y]
  const first = step().mobs
  assert.deepEqual(first.slice(0,3).map(tile),mobs.slice(0,3).map(tile))
  assert.notDeepEqual(first.slice(3).map(tile),mobs.slice(3).map(tile))
  for (let t=2; t<66; t++) {
    const frame = step()
    if (t === 2) {
      assert.equal(frame.mobs[0].facing,0)
      assert.notDeepEqual(tile(frame.mobs[0]),tile(mobs[0]))
    }
    assert.equal(frame.mobs.length,mobs.length)
    if (i === 0 && t <= 18) {
      // Count from the NPC spawn frame, including the approach. Movement
      // skips the 3/4/5 slots without shifting later slots.
      const expected = new Map([[3,10856],[4,10853],[5,10850]])
      assert.deepEqual(frame.mobs.slice(0,3).filter(m=>m.animation!==-1).map(m=>m.animation),
        t>=9 && expected.has(t%6) ? [expected.get(t%6)] : [])
    }
    if (t === 18) assert(frame.mobs.slice(0,3).every(m => m.facing === 1))
    assert.equal(frame.hp,99)
    for (const mob of frame.mobs) {
      if (mob.animation===10893) specials.set(mob.index,t)
      for (const orb of mob.orbs) if (orb !== -1) {
        assert.equal(mob.id,manticore)
        charges.add(orb)
      }
    }
    for (const shot of frame.shots) {
      const source = frame.mobs.find(m=>m.index===shot.source)
      assert(source)
      assert.equal(source.id,projectileSources.get(shot.id))
      if ([1446,2674,2265].includes(shot.id)) {
        const explosion = shot.id===2265
        assert.equal(t-specials.get(source.index),explosion ? 6 : 3)
        assert.deepEqual([shot.target,shot.toX,shot.toY,shot.delay],[65535,1815,3108,explosion ? 0 : 30])
        if (shot.id===1446) {
          assert(frame.sounds.some(([id])=>id===8356))
          send({target:[-6,0]}) // dodge the locked tile
        } else if (explosion) send({target:[-7,0]})
        seenShots.add(shot.id)
        continue
      }
      assert.equal(shot.target,0)
      assert.equal(shot.toY,3108)
      const distance = Math.max(Math.abs(shot.x-shot.toX),Math.abs(shot.y-shot.toY))
      if (shot.id===130 || shot.id===9) {
        assert.deepEqual([t%6,shot.delay,shot.end],[shot.id===130 ? 4 : 5,10,30])
        if (shot.id===130) assert(frame.sounds.some(([id])=>id===7961))
      }
      assert(shot.end > shot.delay)
      if (shot.id===2673) assert.deepEqual([shot.delay,shot.end],[58,90])
      if (shot.id===1459)
        assert.deepEqual([source.animation,shot.delay,shot.end],[10859,67,Math.max(80,67+4*distance)])
      if (shot.id===2520) {
        assert.deepEqual([source.animation,shot.delay,shot.end],[10903,50,76+8*distance])
        assert(frame.sounds.some(([id,delay])=>id===5774 && delay===shot.end))
      }
      seenShots.add(shot.id)
    }
  }
  const arrival = step()
  assert.equal(arrival.ticks,66)
  const extra = arrival.mobs.slice(mobs.length)
  const reinforcements = [[12810],[12810,shaman],[12812],[12812,shaman]]
  assert.deepEqual(extra.map(m=>m.id),reinforcements[Math.floor(i/3)])
  for (const mob of extra) assert.equal(mob.animation,({12810:10862,12811:10861,12812:10845})[mob.id])
  // Reinforcements keep acting after the original wave.
  assert.deepEqual(step().mobs.map(m=>[m.index,m.id]),[...mobs,...extra].map(m=>[m.index,m.id]))
}

assert.deepEqual(charges,new Set([2681,2683,2685]))
assert.deepEqual(seenShots,new Set(projectileSources.keys()))

// Standing still through the fifth attack takes typeless damage six ticks later.
start(2)
for (let t=1; t<=29; t++) {
  const frame = step()
  const ranger = frame.mobs.find(m=>m.id===javelin)
  if (t>=3 && t%5===3) assert.equal(ranger.animation,t===23 ? 10893 : 10892)
  assert.equal(frame.hp,t===29 ? 54 : 99)
}

// A shorter approach allows the Archer's first slot, not the Seer's. Accurate
// attacks carry native impact graphics even when the damage roll is zero.
math.random = () => 0.001
start(2)
step()
step()
const volley = step()
assert.deepEqual(volley.shots.map(s=>[s.id,s.end,s.impact]),[[1459,103,1460],[2673,90,0]])
assert.deepEqual(volley.sounds,[[8339,103],[8348,90]])
assert.deepEqual(step().shots,[])
assert.deepEqual(step().shots.map(s=>s.id),[9])
for (let t=6; t<10; t++) step()
const seer = step()
assert.deepEqual(seer.shots.map(s=>[s.id,s.impact]),[[130,131]])
assert.equal(seer.ticks,10)
start(7)
step()
step()
const shock = step()
assert.deepEqual(shock.shots.map(s=>[s.id,s.end,s.impact]),[[2673,90,0],[2520,156,2254]])
assert.deepEqual(shock.sounds,[[8348,90],[5774,156]])

// A Venator shot bounces by the arena's real chunks. West of the north-west
// pillar the Minotaur is in a lower-priority chunk than the Shaman and Javelin,
// so the second bounce goes on to the Javelin, although the Minotaur arrived last.
{
  const world = require('./worker-harness.cjs')('?desktop&waves')
  world.send({wave:8,aggressive:false,preconstructed:{player:{x:17,y:20},countdown:false,reinforcements:'none',npcs:[
    {type:'serpent-shaman',x:19,y:16,attackPattern:null},{type:'javelin-colossus',x:20,y:16,attackPattern:null},
    {type:'minotaur',x:16,y:16,attackPattern:null}]}})
  let frame = world.step()
  while (frame.mobs.length<3) frame = world.step()
  const names = {12811:'shaman',12812:'minotaur',12817:'javelin'}, struck = []
  const bow = Array.from({length:28},(_,i)=>inventory(frame,i)).indexOf(27610)
  world.send({equip:bow,item:27610})
  world.send({attack:frame.mobs.find(m=>m.id===12812).index})
  for (let t=0; t<12; t++) {
    frame = world.step()
    for (const m of frame.mobs) if (m.hits.length) struck.push(`${t} ${names[m.id]} ${m.hits.length}`)
  }
  assert.deepEqual(struck,[2,6,10].flatMap(t=>[`${t} shaman 1`,`${t} minotaur 1`,`${t+1} javelin 1`]))
}

// NPCs that appear in one chunk together are ranked by index, highest first, so
// a shot at the Archer (2) on its spawn bounces to the Seer (3), not the Berserker (1).
{
  const world = require('./worker-harness.cjs')('?desktop&waves')
  let seed = 7, shots = 0
  world.math.random = () => (seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) / 2**32
  for (let run=0; run<10; run++) {
    world.send({wave:1,aggressive:false})
    let frame = world.step()
    while (!frame.mobs.length) frame = world.step()
    const [berserker,archer,seer] = [12816,12814,12815].map(id=>frame.mobs.find(m=>m.id===id))
    if (new Set([berserker,archer,seer].map(m=>`${m.x>>3},${m.y>>3}`)).size>1) continue
    world.send({equip:Array.from({length:28},(_,i)=>inventory(frame,i)).indexOf(27610),item:27610})
    world.send({attack:archer.index})
    do frame = world.step(); while (!frame.mobs.some(m=>m.hits.length))
    assert.deepEqual(frame.mobs.filter(m=>m.hits.length).map(m=>m.index),[archer.index,seer.index])
    shots++
  }
  assert(shots>3)
}

// Reinforcements arrive from the side the player was on a tick earlier, in
// different columns more than four tiles away. With none free the Minotaur
// takes the first column and the Shaman the arena centre.
{
  const arrivals = (wave,x,y) => {
    const world = require('./worker-harness.cjs')('?desktop&waves')
    let seed = 7, seen = new Set()
    world.math.random = () => (seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) / 2**32
    for (let run=0; run<40; run++) {
      world.send({wave,aggressive:false})
      let frame = world.step()
      while (!frame.mobs.length) frame = world.step()
      world.send({target:[x-24,y-24]})
      const before = frame.mobs.length
      while (frame.ticks<66) frame = world.step()
      seen.add(frame.mobs.slice(before).map(m=>[m.x-1798,3132-m.y].join()).join(' '))
    }
    return [...seen].sort()
  }
  const pairs = y => [25,26,27].flatMap(a=>[25,26,27].filter(b=>b!==a).map(b=>`${a},${y} ${b},${y}`))
  assert.deepEqual(arrivals(1,26,26),['25,12','26,12','27,12'])
  assert.deepEqual(arrivals(1,26,27),['25,40','26,40','27,40'])
  assert.deepEqual(arrivals(10,26,17),pairs(12))
  assert.deepEqual(arrivals(10,21,16),['26,12 27,12','27,12 26,12'])
  assert.deepEqual(arrivals(10,22,16),['27,12 26,28'])
  assert.deepEqual(arrivals(10,26,16),['25,12 26,28'])
  assert.deepEqual(arrivals(10,30,16),['25,12 26,28'])
}

// Lose wave 11 on seeded rolls, then restart and win using only normal worker inputs.
let seed = 1
math.random = () => (seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) / 2**32
let state = start(11)
for (let t=0; t<100 && state.phase===2; t++) state = step()
assert.deepEqual([state.wave,state.phase,state.mobs.length,state.hp],[11,4,0,0])
// Clear wave 1 from the north start with the usual switches, wherever the
// shaman and the warband spawn. Colosim LOS ?13201.#2576 puts the player on
// trainer tile (26,19). The loadout has no whip, so the Blade of Saeldor hits
// the Archer. Each Fremennik dies to one hit of the style it is weak to.
const slot = (frame,item) => Array.from({length:28},(_,i)=>inventory(frame,i)).indexOf(item)
const wear = (frame,...items) => { for (const item of items) send({equip:slot(frame,item),item}) }
const near = (a,b,radius) => Math.abs(a.x-b.x)<=radius && Math.abs(a.y-b.y)<=radius
math.random = Math.random
send({wave:1,setup:true})
// Walk to the start tile on the setup screen. Byte 112 is the movement code.
send({target:[2,-5]})
let walking = 0
while (step().player[112]) assert(++walking<10)
assert(walking>0)
// A restore dropped on the start tile is still there in the next wave.
send({drop:21,item:3024})
state = start(1)
const [berserker,archer,mage,serpent] = [...warband,shaman].map(id=>state.mobs.find(m=>m.id===id))
const hits = new Map(state.mobs.map(m=>[m.index,[]]))
let stage = 0
for (let t=0; t<60 && state.phase===2; t++) {
  const mob = ({index}) => state.mobs.find(m=>m.index===index)
  const snake = mob(serpent) ?? serpent
  const beside = [snake.x-1798-24,3132-snake.y-1-24] // north of the shaman
  if (stage===0) { // Shadow, Occult necklace and Confliction gauntlets
    send({attack:berserker.index})
    send({prayer:21}) // Protect from Magic against the shaman and the Seer
    stage++
  } else if (stage===1) { // run towards the shaman in melee gear with Zeal
    send({target:beside})
    wear(state,23995,22322,22981,29801)
    send({prayer:35})
    stage++
  } else if (stage===2) {
    send({attack:archer.index})
    stage++
  } else if (stage===3 && !mob(archer).hp) { // run next to the shaman in ranged gear with Rigour
    send({target:beside})
    wear(state,27610,26235,33639,28310,27238,28951,27235,27241)
    send({prayer:33})
    stage++
  } else if (stage===4) {
    // Two Venator shots bounce to the Seer once it follows the player in.
    if (!near(mob(mage),snake,2)) send({target:beside})
    else {
      send({attack:serpent.index})
      stage++
    }
  } else if (stage===5 && !mob(mage).hp) {
    wear(state,13652,22981,29801,26382,30753,30756,28307)
    send({prayer:35})
    stage++
  } else if (stage===6) {
    send({special:true})
    send({attack:serpent.index})
    stage++
  } else if (stage===7 && state.special===50) {
    send({special:true})
    stage++
  }
  state = step()
  for (const m of state.mobs) {
    if (!m.hp) assert.equal(m.facing,0)
    if (m.hits.length) hits.get(m.index).push(m.hits)
  }
}
assert.deepEqual([berserker,archer,mage].map(m=>hits.get(m.index)),[[[48]],[[50]],[[26],[24]]])
// The second claw special is left over when the first finishes the shaman.
assert(state.special<=50)
assert.equal(state.phase,3)
// The cleared arena stays live, and the next wave keeps its switches and HP.
const carried = state.hp
state = step({equip:slot(state,27610),item:27610})
assert.deepEqual([state.phase,equipment(state,3)],[3,27610])
send({wave:2})
for (let i=0; i<5; i++) assert.equal(step().phase,1)
state = step()
assert.deepEqual([state.wave,state.mobs.length,equipment(state,3)],[2,5,27610])
assert.deepEqual(state.items,[{id:3024,x:1824,y:3113}])
assert(state.hp>=carried && state.hp<=carried+1) // at most one regen tick

// Both possible prayer orders. The second manticore holds its charged
// graphics for five extra ticks while the first one fires.
for (const roll of [0.31,0.79]) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => roll
  arena.send({wave:9,south:true,aggressive:true})
  const previousCharges = new Map()
  const order = roll < 0.5 ? [2683,2681,2685] : [2681,2683,2685]
  for (let tick = -5; tick <= 20; tick++) {
    const frame = arena.step()
    if (tick < 0) continue
    const pair = frame.mobs.filter(mob => mob.id === manticore)
    assert.equal(pair.length,2)
    for (const [i,mob] of pair.entries()) {
      // RSProx: the first orb shows 8 ticks after a wave-start spawn and
      // the throw starts at 13, since the spawn cooldown delays the pick.
      const launch = 13 + i*5
      const expected = order.map((id,slot) =>
        (tick >= 8+slot && tick < launch+slot) || (i===0 && tick>=18+slot) ? id : -1)
      assert.deepEqual(mob.orbs,expected)
      const shots = frame.shots.filter(shot=>shot.source===mob.index)
      assert.deepEqual(shots.map(shot=>shot.id),tick>=launch && tick<launch+3 ? [order[tick-launch]] : [])
      // A client resolves each projectile against its own shooter's prior slots.
      for (const shot of shots)
        assert.equal(previousCharges.get(shot.source).indexOf(shot.id),tick-launch)
      previousCharges.set(mob.index,mob.orbs)
    }
  }
}

// Solar Flare is opt-in. Sol's four flares arrive three ticks after
// landing, crawl once every two ticks, and pause at corners only on tier I.
for (const tier of [1,2]) {
  const arena = require('./worker-harness.cjs')('?desktop&waves&solarFlare='+tier)
  arena.math.random = () => .1
  arena.send({wave:12})
  const frames = Array.from({length:24},()=>arena.step()).slice(5)
  assert.equal(frames[2].mobs.length,1)
  assert.deepEqual(frames[3].mobs.slice(1).map(m=>[m.id,m.x,m.y]),[
    [12826,1823,3108],[12826,1826,3108],[12826,1823,3105],[12826,1826,3105]])
  assert.deepEqual(frames.slice(3,7).map(f=>f.mobs[1].x),[1823,1822,1822,1821])
  assert.equal(frames[12].mobs[1].y,tier===1 ? 3108 : 3109)
  assert.equal(frames[15].mobs[0].animation,10885)
  assert.deepEqual(frames.slice(15,19).map(f=>f.ground.length>0),[false,false,false,true])
  assert(frames[18].ground.length>100)
  assert.equal(arena.step({wave:1,setup:true}).mobs.length,0)
  arena.send({wave:1})
  const wave = Array.from({length:6},()=>arena.step()).pop()
  assert.equal(wave.mobs.filter(m=>m.id===12826).length,4)
}

// Sol enters alone, even if a regular wave's formation controls were set.
math.random = () => 0.61
state = start(12,{south:true,aggressive:false})
assert.deepEqual(state.mobs.map(m=>[m.id,m.x,m.y,m.hp,m.maxHp,m.animation]),
  [[12821,1823,3108,1500,1500,10877]])
send({equip:2,item:22325})
send({attack:state.mobs[0].index})
for (let t=1; t<=9; t++) {
  state = step()
  assert.equal(state.mobs.length,1)
  if (t===5) {
    assert.equal(state.mobs[0].animation,10883)
    assert.match(state.message,/footwork/)
    assert(state.mobs[0].hp<1500)
  }
  if (t===8) {
    assert(state.ground.length>0)
    assert.deepEqual(new Set(state.ground.map(([id])=>id)),new Set([2669,2670,2671]))
    const boss = state.mobs[0]
    for (const [,x,y,delay,height] of state.ground) {
      assert(x>1817 && x<1832 && y>3099 && y<3114)
      const radius = Math.max(Math.abs(x-boss.x-2),Math.abs(y-boss.y-2))
      assert.deepEqual([delay,height],[2*radius,0])
    }
  } else assert.equal(state.ground.length,0)
  assert.equal(state.hp,t>=8 ? 68 : 99)
}
// Four scythe attacks cross 1,350 HP. A crystal appears, then pools
// spawn under the player and begin dealing damage three ticks later.
for (let t=10; t<=19; t++) state = step()
assert(state.mobs[0].hp<=1350)
assert.equal(state.mobs.filter(m=>m.id===12824).length,1)
state = step()
assert(state.ground.some(([id,x,y])=>id===2698 && x===1825 && y===3107))
assert(state.ground.filter(([id])=>id===2698).every(([,,,delay,z])=>delay===30 && z===0))
assert.deepEqual(state.sounds,[[8053,30],[10046,90]])
const beforePool = state.hp
assert.equal(step().hp,beforePool)
assert.equal(step().hp,beforePool)
const poolDamage = step()
assert(poolDamage.hp<beforePool)
assert(!poolDamage.sounds.some(([id])=>id===8093))
step()
for (let t=0; t<40 && state.phase===2; t++) state = step()
assert.equal(state.phase,4)
const retry = start(12)
assert.deepEqual([retry.mobs[0].hp,retry.message,retry.ground,retry.mobs.length],[1500,'',[],1])
assert.equal(step({wave:12,setup:true}).phase,0)

// A crystal steps three ticks after it appears, then every second tick. It stands still from the tick a
// volley starts, and its charge and beam come three and seven ticks in. A thrall never moves or attacks.
{
  const {step,math} = require('./worker-harness.cjs')('?desktop&waves')
  math.random = () => 0.61
  step({spell:195})
  step()
  const thrall = step().mobs[0]
  step({wave:12})
  for (let i=0; i<4; i++) step()
  let frame = step()
  step({equip:2,item:22325})
  const boss = frame.mobs.find(m=>m.id===12821)
  step({attack:boss.index})
  const crystal = [], ghosts = []
  for (let t=3; t<=33; t++) {
    frame = step(t%3===0 && frame.hp<60 ? {eat:17+(t/3)%4,item:6685} : undefined)
    if (frame.hp) ghosts.push(...frame.mobs.filter(m=>m.id===thrall.id))
    crystal.push(...frame.mobs.filter(m=>m.id===12824))
  }
  assert(ghosts.length>20)
  assert(ghosts.every(m=>m.x===thrall.x && m.y===thrall.y && m.animation===-1))
  const plays = id => crystal.findIndex(m=>m.animation===id)
  const volley = plays(10801)-3
  assert.deepEqual([plays(10798),plays(10802)],[0,volley+7])
  assert.deepEqual(crystal.flatMap((m,i)=>i && Math.abs(m.x-crystal[i-1].x)+Math.abs(m.y-crystal[i-1].y)===1 ? [i] : []),[3,5])
  assert.deepEqual([crystal.at(-1).x,crystal.at(-1).y],[crystal[volley].x,crystal[volley].y])
}

// A phase skip reaches the client as his Hitpoints and crystals. Going back also clears his pools.
{
  step({wave:12,setup:true})
  step({wave:12})
  for (let i=0; i<5; i++) step()
  const sol = frame => [frame.mobs.find(m=>m.id===12821).hp,frame.mobs.filter(m=>m.id===12824).length,
    frame.effects.some(([kind])=>kind==='clearSolPools')]
  assert.deepEqual(sol(step({solPhase:3})),[749,2,false])
  let frame = step()
  for (let i=0; i<20 && frame.message!=="You can't win!"; i++) frame = step()
  assert.deepEqual([frame.message,...sol(frame)],["You can't win!",749,3,false])
  assert.deepEqual(sol(step({solPhase:0})).filter((_,i)=>i!==1),[1500,true])
  assert.deepEqual(sol(step({solPhase:6})),[1500,0,false])
  step({wave:12,setup:true})
}

// A Start can leave out some of his attacks. The next one without the field has them all again.
{
  const attacks = withoutAttacks => {
    step({wave:12,setup:true})
    step({wave:12,withoutAttacks})
    const played = []
    for (let i=0; i<22; i++) played.push(...step().mobs.filter(m=>m.id===12821 && m.animation>=0).map(m=>m.animation))
    return [...new Set(played)]
  }
  const landing = 10877, spear = 10883, grapple = 10884
  assert.deepEqual(attacks(['spear','shield','triple','phases']),[landing,grapple])
  assert.deepEqual(attacks(['spear','shield','triple','grapple','phases']),[landing])
  assert.equal(attacks()[1],spear)
  step({wave:12,setup:true})
}

// His recorded entrance adds six ticks. He stands up at -6 and is gone at -2, when the player
// moves to the start tile. Clicks do nothing from -4 until he has landed.
{
  const sol = {wave:12,south:false,aggressive:true,setup:false,entrance:true}
  const moved = frame => (frame.player[112] & 0x7f) !== 0 // a step, a run or a teleport
  const seat = frame => frame.mobs.map(m=>[m.id,m.x,m.y,m.animation])
  const ticks = frame => frame.effects.filter(([kind])=>kind==='entrance').map(([,left])=>left)
  let frames = [step(sol)]
  for (let left=10; left>=0; left--) frames.push(step(left<=4 && left>0 ? {target:[-3,3]} : undefined))
  assert.deepEqual(frames.map(ticks),[[11],[10],[9],[8],[7],[6],[5],[4],[3],[2],[1],[]])
  assert.deepEqual(frames.map(f=>f.phase),[...Array(11).fill(1),2])
  assert.deepEqual(frames.slice(0,9).map(seat),[11,10,9,8,7,6,5,4,3].map(left=>[[12827,1823,3123,left===6 ? 10876 : -1]]))
  assert.deepEqual(frames.slice(9).map(seat),[[],[],[[12821,1823,3108,10877]]])
  assert.deepEqual(frames.slice(7,11).map(moved),[false,false,true,false])
  assert(moved(step({target:[-3,5]})))

  // A skip lands him on the next tick, at any point.
  for (const before of [1,6,10]) {
    step({wave:12,setup:true})
    step(sol)
    for (let i=1; i<before; i++) step()
    const landed = step({skipEntrance:true})
    assert.deepEqual([landed.phase,seat(landed),ticks(landed)],[2,[[12821,1823,3108,10877]],[]])
  }
  // Other waves ignore the option.
  step({wave:1,setup:true})
  frames = [step({...sol,wave:1}),step(),step(),step(),step(),step()]
  assert.deepEqual(frames.flatMap(ticks),[])
  assert.equal(frames[5].phase,2)
  step({wave:12,setup:true})
}
assert.equal(start(2).mobs.length,5)

console.log('Trainer setup, gear, potions, combat XP, all 12 waves, reinforcements, projectiles, manticore charges, combat, defeat, retry and victory passed')
