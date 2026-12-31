// A replay link holds one attempt and the setup before it, never earlier play,
// and a fresh worker rebuilds that attempt to the same frames.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require(require.resolve('esbuild',{paths:[path.resolve(__dirname,'../../../../osrs-sdk')]}))
const nodeWorker = require('./node-worker.cjs')
const {decode} = require('./worker-harness.cjs')

const {code} = esbuild.transformSync(fs.readFileSync(path.join(__dirname,'replay-codec.ts'),'utf8'),{loader:'ts',format:'cjs'})
const codec = {exports:{}}
new Function('module','exports',code)(codec,codec.exports)
const {decodeReplay,encodeReplay} = codec.exports

function live(search) {
  let now = 0, tick, frame
  const worker = nodeWorker(search,{
    performance:{now:()=>now},
    setTimeout(fn,ms) { tick = () => { now += ms; fn() } },
    postMessage(data) { frame = Buffer.from(data) }
  })
  const send = data => worker.onmessage({data})
  send('start')
  return {worker, send, step() { tick(); return decode(frame) }}
}

// Play until the wave ends, attacking now and then. Returns the last frame.
function fight(world, limit=1500) {
  for (let t = 0; t < limit; t++) {
    const frame = world.step()
    if (frame.phase === 3 || frame.phase === 4) return frame
    const target = frame.mobs.filter(m => m.hp > 0).sort((a,b) => a.hp-b.hp)[0]
    if (frame.phase === 2 && t % 5 === 0 && target) world.send({attack:target.index})
  }
  throw Error('The wave never ended')
}

// A client's check before sharing a link: a fresh worker rebuilds the attempt from the link alone.
async function verify(link) {
  const result = await new Promise(resolve => {
    const worker = nodeWorker('?desktop&waves&setups&replay',{
      performance:{now:()=>0},
      setTimeout() { throw Error('A replay must not start the worker clock') },
      postMessage(data) { if (data?.inflated !== undefined) resolve(data) }
    })
    worker.onmessage({data:{verify:link}})
  })
  return result.inflated
}

;(async () => {
  // Live sessions draw their own seeds.
  const seeds = [live('?desktop&waves&setups'), live('?desktop&waves&setups')].map(w => w.worker.replayWave().catch(e => e.message))
  assert.deepEqual(await Promise.all(seeds), Array(2).fill('Finish a wave before copying its replay'))

  const world = live('?desktop&waves&setups&setupWave=1&seed=4660')
  // An unrecorded first attempt: supplies dropped and a dose drunk in setup, then a death.
  world.send({drop:22,item:3024})
  world.send({target:[2,-4]})
  for (let i = 0; i < 4; i++) world.step()
  world.send({eat:24,item:23685})
  world.step()
  world.send({wave:1,south:false,aggressive:true,setup:false})
  assert.equal(fight(world).phase, 4)
  await world.worker.replayWave()

  // Retry without reloading. The link starts at the retry's Start and holds nothing earlier.
  world.send({prayer:21}) // ignored while dead, and before the retry
  world.send({wave:1,south:false,aggressive:true,setup:false})
  assert.equal(fight(world).phase, 4)
  const link = await world.worker.replayWave()
  const retry = await decodeReplay(link)
  assert.deepEqual(retry.events[0], [0,{wave:1,south:false,aggressive:true,setup:false}])
  assert(retry.events.slice(1).every(([,m]) => m.attack !== undefined), 'only the attempt\'s own attacks follow')
  assert.equal(retry.view[0], 0)
  // The dropped restore, the death tile and session XP carry into the attempt record.
  assert.deepEqual(retry.attempt.floor.map(([id]) => id), [3024])
  assert(retry.attempt.xp.length > 0)
  assert.equal(await verify(link), true)

  // Back to setup, a new setup, then a recorded wave: the link holds that setup and wave only.
  world.send({wave:1,setup:true})
  world.step()
  world.send({take:[-7,0],item:3024})
  for (let i = 0; i < 12; i++) world.step()
  world.send({prayer:33})
  world.step()
  world.send({wave:1,south:true,aggressive:true,setup:false})
  assert.equal(fight(world).phase, 4)
  const setupLink = await world.worker.replayWave()
  const setup = await decodeReplay(setupLink)
  assert.deepEqual(setup.events.slice(0,3).map(([,m]) => m), [
    {take:[-7,0],item:3024}, {prayer:33}, {wave:1,south:true,aggressive:true,setup:false}])
  assert.equal(setup.view[0], setup.events[2][0])
  assert.equal(await verify(setupLink), true)

  // One action a tick late changes the fight, and the frame hash says so.
  const late = setup.events.findIndex(([,m]) => m.attack !== undefined)
  const tampered = {...setup, events:setup.events.map(([t,m],i) => [i === late ? t+1 : t, m])}
  assert.equal(await verify(await encodeReplay(tampered)), false)

  // A wave carried over from a clear depends on the wave before it, so it is refused.
  const run = live('?desktop&waves&setups&setupWave=1&seed=7')
  run.step()
  // One passive shaman and no warband, fought under Protect from Magic, so the wave clears.
  run.send({prayer:21})
  run.send({wave:1,south:false,aggressive:false,setup:false,preconstructed:{
    npcs:[{type:'serpent-shaman',x:25,y:24,attackPattern:null}], player:null, countdown:false, reinforcements:'none'}})
  assert.equal(fight(run).phase, 3)
  run.send({wave:2,south:false,aggressive:true,setup:false})
  fight(run)
  await assert.rejects(run.worker.replayWave(), /continued from the last one/)

  const walks = [[0,{target:[2,-4]}], [0,{target:[2,-4],invertRun:true}]]
  assert.deepEqual((await decodeReplay(await encodeReplay({...setup, events:walks}))).events, walks)

  // Links carry only actions the format names, never arbitrary JSON.
  await assert.rejects(encodeReplay({...setup, events:[[0,{note:'hi'}]]}), /cannot store/)
  await assert.rejects(decodeReplay('not a link!'), /damaged/)
  console.log('Replay links hold one attempt, rebuild from a fresh worker, and refuse carried-over waves and bad links')
})().catch(error => { console.error(error); process.exitCode = 1 })
