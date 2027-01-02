const assert = require('node:assert/strict')
const create = () => require('./worker-harness.cjs')('?desktop&waves')
const inventory = (frame,slot) => frame.player.readUInt16LE(28+slot*3)-1
const prayers = ({player:p}) => p[17]<<24 | p[16]<<16 | p[19]<<8 | p[18]

{
  const {step} = create()
  const swapped = step({equip:10,item:28310})
  assert.equal(inventory(swapped,10),28307)
  assert.equal(inventory(step({equip:10,item:28307}),10),28310)
}

{
  const {step,send} = create()
  const quick = step({quick:true})
  assert.equal(prayers(quick), 1<<13)
  assert.equal(quick.flags,6)
  assert.deepEqual(quick.sounds,[[2677,0],[12645,0]])
  assert.equal(prayers(step({quick:true})),0)
  send({quick:true})
  const flick = step({quick:true})
  assert.equal(prayers(flick),0)
  assert.equal(flick.flags,0)
  // A client's own selection, Protect from Melee and Rigour, replaces the default.
  const chosen = {quick:true,prayers:1<<14 | 1<<24}, own = step(chosen)
  assert.equal(prayers(own),chosen.prayers)
  assert.equal(own.flags,2)
  assert.deepEqual(own.sounds,[[2676,0],[2685,0]])
  assert.equal(prayers(step(chosen)),0)
  const zeal = step({prayer:35})
  assert.equal(zeal.flags,4)
  assert.equal(prayers(zeal),0)
  assert.deepEqual(zeal.sounds,[[12645,0]])
  const rigour = step({prayer:33})
  assert.equal(rigour.flags,0)
  assert.equal(prayers(rigour),1<<24)
  assert.equal(step({prayer:35}).flags,4)
  assert.equal(step({prayer:35}).flags,0)
  const mage = step({prayer:21})
  assert.deepEqual(mage.sounds,[[2675,0]])
  assert.equal(prayers(step({prayer:23})),1<<14)
  assert.deepEqual(step().sounds,[])
}

{
  const {step} = create()
  for (let i=1;i<100;i++) step()
  assert.deepEqual(step().levels,[117,117,117,111,99])
  const combat = step({eat:24,item:23685})
  assert.deepEqual([combat.combat,combat.hp,inventory(combat,24)],[500,89,23688])
  assert.deepEqual(combat.sounds,[[2401,0],[510,20]])
  assert.equal(step({eat:25,item:23733}).ranged,0)
  step()
  const ranged = step({eat:25,item:23733})
  assert.deepEqual([ranged.combat,ranged.ranged,ranged.hp,inventory(ranged,25)],[497,500,79,23736])
  for(let t=4;t<500;t++){
    const f = step()
    assert.deepEqual(f.levels,[118,118,118,112,99])
    assert.equal(f.combat,500-t)
    assert.equal(f.ranged,503-t)
  }
  assert.deepEqual(step().levels,[99,99,99,112,99])
  step()
  step()
  assert.deepEqual(step().levels,[99,99,99,99,99])
  const reset = step({wave:1,setup:true})
  assert.deepEqual([reset.hp,reset.combat,reset.ranged,inventory(reset,24)],[99,0,0,23685])
}

{
  const {step} = create()
  assert.equal(step('hit').hp,87)
  assert.deepEqual(step({prayer:16}).sounds,[[2678,0]])
  for (let i=1;i<49;i++) assert.equal(step().hp,87)
  assert.equal(step().hp,88)
  assert.equal(step({prayer:16}).hp,88)
  for (let i=1;i<99;i++) assert.equal(step().hp,88)
  assert.equal(step().hp,89)
}

{
  const {step,send,math} = create()
  math.random = ()=>0.99
  assert.equal(inventory(step({eat:26,item:30875}),26),30875)
  send({equip:16,item:13652})
  assert.equal(step({special:true}).flags,1)
  send({wave:1,aggressive:false})
  for(let i=0;i<5;i++) step()
  const target = step().mobs[0]
  let attack = step({attack:target.index})
  for(let t=0;t<12 && attack.special===100;t++) attack=step()
  assert.deepEqual([attack.special,attack.flags],[50,0])
  assert.deepEqual(attack.sounds,[[4138,10],[4140,30],[4141,42],[4141,60]])
  // Sequence 7514 with the first sound's delay, on the attack's own tick.
  assert(attack.player.includes(Buffer.from([7514>>8,7514&255,256-10])))
  const surge = step({eat:26,item:30875})
  assert.equal(surge.mobs.find(m=>m.index===target.index).hits.length,2)
  assert.deepEqual([surge.special,surge.surge,inventory(surge,26)],[75,50,30878])
  assert.deepEqual(surge.sounds,[[2401,0],[6182,0]])
  const after = Array.from({length:9},(_,i)=>step(i ? undefined : {attack:target.index}))
  assert(after.every(frame=>frame.surge===50))
  // Normal claw attacks play 393 at once.
  assert(after.some(frame=>frame.sounds.some(([id])=>id===4139) && frame.player.includes(Buffer.from([393>>8,393&255,0]))))
  const blocked = step({eat:26,item:30878})
  assert.deepEqual([blocked.surge,inventory(blocked,26)],[49,30878])
  const reset = step({wave:1,setup:true})
  assert.deepEqual([reset.special,reset.surge,reset.flags],[100,0,0])
}
// Dinh's bulwark: poses, glow, then a Shield Bash on ten NPCs around the player and two beyond its reach.
{
  const {step,send,math} = create()
  math.random = () => 0.5
  send({loadout:[0,0,0,28810,0,22322,0,0,0,0,0,21015,...Array(27).fill(0)]})
  step()
  const worn = step({equip:0,item:21015})
  assert.deepEqual([0,1].map(slot=>inventory(worn,slot)),[28810,22322])
  assert.deepEqual(worn.effects,[['playerGraphic',1336,0,0,0]])
  assert.deepEqual(worn.sounds,[[2245,0]])
  const poses = Buffer.from([7508,823,7510,7510,7510,7510,7509].flatMap(id=>[id>>8,id&255]).reverse().map(value=>value+128 & 255))
  assert(worn.player.includes(poses))

  const at = (x,y) => ({type:'serpent-shaman',x,y,attackPattern:null})
  const near = [[-2,-2],[-1,-2],[0,-2],[1,-2],[2,-2],[-2,2],[-1,2],[0,2],[5,5]].map(([x,y])=>at(26+x,26+y))
  // The clicked NPC comes last in the region's order.
  send({wave:4,aggressive:false,preconstructed:{player:{x:26,y:26},countdown:false,reinforcements:'none',
    npcs:[at(32,26),at(26,20),...near,at(27,26)]}})
  let frame = step()
  while (!frame.mobs.length) frame = step()
  const target = frame.mobs.find(mob=>mob.x===1798+27 && mob.y===3132-26)
  send({prayer:21}) // Protect from Magic, against twelve shamans.
  send({special:true})
  send({attack:target.index})
  for (let i=0; frame.special===100; i++) { assert(i<10); frame = step() }
  assert.deepEqual([frame.special,frame.flags,frame.spot],[50,0,-1])
  assert.deepEqual(frame.effects.filter(([kind])=>kind!=='varbit'),[['playerGraphic',1336,1,0,0],['areaSound',3454,1798+26,3132-26,5,0]])
  assert(!frame.sounds.some(([id])=>id===3454))
  assert(frame.player.includes(Buffer.from([7511>>8,7511&255,0])))
  const landed = step()
  const hit = landed.mobs.filter(mob=>mob.hits.length)
  assert.equal(hit.length,9)
  assert(hit.some(mob=>mob.index===target.index))
  assert(hit.every(mob=>mob.hits.length===1 && Math.abs(mob.x-1824)<=5 && Math.abs(mob.y-3106)<=5))
  assert.equal(landed.special,50)
  // The next attack is an ordinary one, five ticks after the special: one NPC and its own sound.
  for (let i=0; i<3; i++) assert(!step().sounds.some(([id])=>id===3454))
  const normal = step()
  assert(normal.sounds.some(([id])=>id===3454))
  assert.deepEqual([normal.special,normal.effects],[50,[]])
  assert.deepEqual(step().mobs.filter(mob=>mob.hits.length).map(mob=>mob.index),[target.index])
}
// One damaging hit and one block in the same update, followed by silence.
{
  const {step,send,math} = create()
  math.random = () => 0.4
  send({wave:2})
  for (let i=0;i<11;i++) step()
  const volley = step()
  assert.deepEqual([volley.ticks,volley.hp],[6,88])
  assert.deepEqual(volley.sounds,[[509,20],[2841,20]])
  assert.deepEqual(step().sounds,[])
  assert.deepEqual(step({wave:2,setup:true}).sounds,[])
}

console.log('Quick prayers, divine durations, special attack, delayed sounds, surge cooldown and reset passed')
