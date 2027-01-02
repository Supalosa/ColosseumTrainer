// Run the production worker bundle on a deterministic clock, without a DOM or network.
const assert = require('node:assert/strict')
const nodeWorker = require('./node-worker.cjs')

// A tutorial card, written by simulation/tutorial.ts.
function decodeCard(block) {
  let cursor = 0
  const byte = () => block[cursor++], word = () => { cursor += 2; return block.readUInt16BE(cursor-2) }
  const id = word(), flags = byte(), left = byte(), asksKey = byte(), length = word()
  const text = block.toString('utf8',cursor,cursor += length)
  const targets = Array.from({length:byte()},() => [['tile','npc','item','worn','prayer','tab'][byte()],word(),word()])
  assert.equal(cursor,block.length)
  return {id,paused:Boolean(flags & 1),held:Boolean(flags & 8),top:Boolean(flags & 16),asksKey:asksKey===255 ? null : asksKey,end:[undefined,'pass','fail'][flags>>1 & 3],left:left===255 ? null : left,text,targets}
}

// Client effects, written by simulation/client-effects.ts.
function decodeEffects(block) {
  const effects = []
  let cursor = 0
  const word = () => { cursor += 2; return block.readUInt16BE(cursor-2) }
  while (cursor<block.length) {
    const kind = block[cursor++]
    if (kind === 1) { const length = word(); effects.push(['message',block.toString('utf8',cursor,cursor += length)]) }
    else {
      const [name,words] = {0:['varbit',2],2:['playerGraphic',4],3:['tileGraphic',5],4:['areaSound',5],5:['location',4],6:['varp',3],7:['entrance',1],8:['clearSolPools',0],9:['join',2],10:['solPool',3],11:['quiverAmmo',1]}[kind]
      effects.push([name,...Array.from({length:words},word)])
    }
  }
  return effects
}

function decode(frame) {
  if (frame.at(-2) & 64) {
    const end = frame.length-5, start = end-frame.readUInt16BE(end)
    const plain = Buffer.concat([frame.subarray(0,start),frame.subarray(-3)])
    plain[plain.length-2] &= ~64
    return {...decode(plain),effects:decodeEffects(frame.subarray(start,end))}
  }
  if (frame.at(-2) & 128) {
    const end = frame.length-5, start = end-frame.readUInt16BE(end)
    const plain = Buffer.concat([frame.subarray(0,start),frame.subarray(-3)])
    plain[plain.length-2] &= 127
    return {...decode(plain),card:decodeCard(frame.subarray(start,end))}
  }
  const [wave,phase,count] = frame.subarray(-3)
  const footer = wave===12 ? frame.length-5-frame.readUInt16BE(frame.length-5) : frame.length-3
  let message='', feedback='', ground=[]
  if (wave===12) {
    let cursor = footer
    const word = () => { cursor+=2; return frame.readUInt16BE(cursor-2) }
    const text = () => { const length=word(); cursor+=length; return frame.toString('utf8',cursor-length,cursor) }
    message = text()
    feedback = text()
    while (cursor<frame.length-5) ground.push([word(),word(),word(),word(),word()])
    assert.equal(cursor,frame.length-5)
  }
  const start = footer - 32*count
  const mobs = Array.from({length:count},(_,i) => {
    const offset = start + 32*i
    const [index,id,x,y,animation,hp,maxHp,a,b,c,d,healed,facing,...orbs] =
      Array.from({length:16},(_,j) => frame.readInt16BE(offset+2*j))
    // 0x4000 marks a maximum hit.
    const landed = [a,b,c,d].filter(hit=>hit>=0)
    const hits = landed.map(hit=>hit & 0x3fff), maxHits = landed.map(hit=>hit >= 0x4000)
    const damage = hits.length ? hits.reduce((sum,n)=>sum+n) : -1
    return {index,id,x,y,animation,hp,maxHp,damage,hits,maxHits,healed,facing,orbs}
  })
  const itemCount = frame.readUInt16BE(start-2)
  const itemStart = start - 2 - 6*itemCount
  const items = Array.from({length:itemCount},(_,i) => {
    const [id,x,y] = Array.from({length:3},(_,j) => frame.readUInt16BE(itemStart+6*i+2*j))
    return {id,x,y}
  })
  const shotCount = frame[itemStart-1]
  const shotStart = itemStart - 1 - 20*shotCount
  const shots = Array.from({length:shotCount},(_,i) => {
    const offset = shotStart + 20*i
    const [id,delay,end,source,target,x,y,toX,toY,impact] =
      Array.from({length:10},(_,j) => frame.readUInt16BE(offset+2*j))
    return {id,delay,end,source,target,x,y,toX,toY,impact}
  })
  const skills = ['attack','defence','strength','range','magic']
  const xpStart = shotStart-7-skills.length*4
  const xp = Object.fromEntries(skills
    .map((skill,i)=>[skill,frame.readUInt32BE(xpStart+i*4)]))
  xp.hitpoint = frame.readUInt32LE(0)
  const trailer = xpStart-14
  const [soundCount,combat,ranged,surge,special,flags,spot] =
    Array.from({length:7},(_,i)=>frame.readInt16BE(trailer+i*2))
  const [duration,cooldown,charges,deathCooldown,result] =
    Array.from({length:5},(_,i)=>frame.readUInt16BE(trailer-10+i*2))
  const spells = {duration,cooldown,charges,deathCooldown,result}
  const end = trailer-10-4*soundCount
  const sounds = Array.from({length:soundCount},(_,i)=>[frame.readUInt16BE(end+i*4),frame.readUInt16BE(end+i*4+2)])
  return {effects:[],wave,phase,spells,xp,message,feedback,ground,mobs,items,shots,combat,ranged,surge,special,flags,spot,sounds,hp:(-frame[6])&255,levels:[...frame.subarray(shotStart-7,shotStart-2)],ticks:frame.readUInt16BE(shotStart-2),player:frame.subarray(0,end),bytes:frame}
}

module.exports = function desktopWorker(search="?desktop") {
  let tick, now=0
  const frames = []
  const worker = nodeWorker(search, {
    performance:{now:()=>now},
    setTimeout(fn,ms) { assert.equal(ms,600); tick=()=>{now+=ms; fn()} },
    postMessage(data) { frames.push(Buffer.from(data)) }
  })
  assert.equal(frames.length,2)
  // A client reads the opening frame's gear before it decodes any trailing block.
  assert.equal(frames[1].at(-2) & 192,0)
  const spawn = frames.shift()
  const initial = decode(frames.shift())
  const send = data => worker.onmessage({data})
  send('start')
  function step(data) {
    if (data !== undefined) send(data)
    tick()
    assert.equal(frames.length,1)
    return decode(frames.shift())
  }
  return {spawn,initial,send,step,math:worker.Math}
}

module.exports.decode = decode
