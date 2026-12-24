// Run the production worker bundle on a deterministic clock, without a DOM or network.
const assert = require('node:assert/strict')
const nodeWorker = require('./node-worker.cjs')

function decode(frame) {
  const [wave,phase,count] = frame.subarray(-3)
  const start = frame.length - 3 - 30*count
  const mobs = Array.from({length:count},(_,i) => {
    const offset = start + 30*i
    const [index,id,x,y,animation,hp,maxHp,a,b,c,d,facing,...orbs] =
      Array.from({length:15},(_,j) => frame.readInt16BE(offset+2*j))
    const hits = [a,b,c,d].filter(hit=>hit>=0)
    const damage = hits.length ? hits.reduce((sum,n)=>sum+n) : -1
    return {index,id,x,y,animation,hp,maxHp,damage,hits,facing,orbs}
  })
  const shotCount = frame[start-1]
  const shotStart = start - 1 - 18*shotCount
  const shots = Array.from({length:shotCount},(_,i) => {
    const offset = shotStart + 18*i
    const [id,delay,end,source,target,x,y,toX,toY] =
      Array.from({length:9},(_,j) => frame.readUInt16BE(offset+2*j))
    return {id,delay,end,source,target,x,y,toX,toY}
  })
  const trailer = shotStart-7-14
  const [soundCount,combat,ranged,surge,special,flags,spot] =
    Array.from({length:7},(_,i)=>frame.readInt16BE(trailer+i*2))
  const end = trailer-4*soundCount
  const sounds = Array.from({length:soundCount},(_,i)=>[frame.readUInt16BE(end+i*4),frame.readUInt16BE(end+i*4+2)])
  return {wave,phase,mobs,shots,combat,ranged,surge,special,flags,spot,sounds,hp:(-frame[6])&255,levels:[...frame.subarray(shotStart-7,shotStart-2)],ticks:frame.readUInt16BE(shotStart-2),player:frame.subarray(0,end)}
}

module.exports = function desktopWorker(search="?desktop") {
  let tick
  const frames = []
  const worker = nodeWorker(search, {
    performance:{now:()=>0},
    setInterval(fn,ms) { assert.equal(ms,600); tick=fn },
    postMessage(data) { frames.push(Buffer.from(data)) }
  })
  assert.equal(frames.length,2)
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
