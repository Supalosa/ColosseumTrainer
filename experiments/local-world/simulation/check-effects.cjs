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
