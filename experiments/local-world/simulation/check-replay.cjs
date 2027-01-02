// A replay link holds one attempt and the setup before it, never earlier play. A fresh worker
// rebuilds that attempt to the same frames, and plays it from its Start.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
const esbuild = require(require.resolve('esbuild',{paths:[path.resolve(__dirname,'../../../../osrs-sdk')]}))
const nodeWorker = require('./node-worker.cjs')
const {decode} = require('./worker-harness.cjs')

const {code} = esbuild.transformSync(fs.readFileSync(path.join(__dirname,'replay-codec.ts'),'utf8'),{loader:'ts',format:'cjs'})
const codec = {exports:{}}
new Function('module','exports',code)(codec,codec.exports)
const {decodeReplay,encodeReplay} = codec.exports

function live(search) {
  let now = 0, tick, frame
  const frames = []
  const worker = nodeWorker(search,{
    performance:{now:()=>now},
    setTimeout(fn,ms) { tick = () => { now += ms; fn() } },
    postMessage(data) { frames.push(frame = Buffer.from(data)) }
  })
  const send = (data,ports) => worker.onmessage({data,ports})
  send('start')
  return {frames, send, step() { tick(); return decode(frame) }, replay() { return worker.replayWave() }}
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

const replaying = (postMessage, clock = () => { throw Error('A check must not start the worker clock') }) => nodeWorker('?desktop&waves&setups&replay',{
  performance:{now:()=>clock.now ?? 0}, setTimeout:clock, postMessage})

/** A client's check before sharing or playing a link: a fresh worker rebuilds the attempt at once. */
async function matches(link) {
  const replay = await decodeReplay(link)
  return new Promise(resolve => replaying(data => resolve(data.matches)).onmessage({data:{check:replay}}))
}

/** Play a link to its end. Returns the frames a client gets. */
async function play(link) {
  const replay = await decodeReplay(link), frames = [], progress = []
  const clock = (wake,ms) => { clock.wake = wake; clock.ms = ms }
  clock.now = 0
  const worker = replaying(data => frames.push(Buffer.from(data)),clock)
  worker.clearTimeout = () => {}
  worker.onmessage({data:{play:replay},ports:[{postMessage:data => progress.push(data)}]})
  worker.onmessage({data:{attack:1}}) // input is ignored
  worker.onmessage({data:{speed:2}})
  worker.onmessage({data:'start'})
  assert.equal(clock.ms,300)
  while (progress.at(-1).tick < progress.at(-1).ticks) { clock.now += 300; clock.wake() }
  return {worker,frames,replay,clock}
}

// What the wave dialog sends, with each of its choices.
const start = (wave,more) => ({wave,south:false,aggressive:true,setup:false,invocations:{},...more})

;(async () => {
  assert.throws(() => live('?desktop&waves&setups').replay(),/Finish a wave/)

  const world = live('?desktop&waves&setups&setupWave=1&seed=4660')
  // An earlier attempt: supplies dropped and a dose drunk in setup, then a death.
  world.send({drop:22,item:3024})
  world.send({target:[2,-4]})
  for (let i = 0; i < 4; i++) world.step()
  world.send({eat:24,item:23685})
  world.step()
  world.send(start(1))
  assert.equal(fight(world).phase, 4)

  // Retry without reloading. The link starts at the retry's Start and holds nothing earlier.
  world.send({prayer:21}) // ignored while dead, and before the retry
  world.send(start(1,{invocations:{solarflare:2}}))
  assert.equal(fight(world).phase, 4)
  const link = await encodeReplay(world.replay()), retry = await decodeReplay(link)
  assert.deepEqual({...retry,continued:false}, JSON.parse(JSON.stringify(world.replay())))
  assert.deepEqual(retry.events[0], [0,start(1,{invocations:{solarflare:2}})])
  assert(retry.events.slice(1).every(([,m]) => m.attack !== undefined), 'only the attempt\'s own attacks follow')
  assert.equal(retry.view[0], 0)
  // The dropped restore, the death tile and session XP carry into the attempt record.
  assert.deepEqual(retry.attempt.floor.map(([id]) => id), [3024])
  assert(retry.attempt.xp.length > 0)
  assert.equal(await matches(link), true)

  // Back to setup, a new setup, then a wave: the link holds that setup and wave only.
  world.send({wave:1,setup:true})
  world.step()
  world.send({take:[-7,0],item:3024})
  for (let i = 0; i < 12; i++) world.step()
  world.send({prayer:33})
  world.step()
  world.send(start(1,{southSpawns:['serpent-shaman']}))
  assert.equal(fight(world).phase, 4)
  const setupLink = await encodeReplay(world.replay()), setup = await decodeReplay(setupLink)
  assert.deepEqual(setup.events.slice(0,3).map(([,m]) => m.take ?? m.prayer ?? m.wave), [[-7,0],33,1])
  assert.equal(setup.view[0], setup.events[2][0])
  assert.equal(await matches(setupLink), true)

  // A viewer gets a login, the world as it stood at Start, what the setup changed for good, then the fight's own frames.
  for (const shared of [link,setupLink]) {
    const {worker,frames,replay,clock} = await play(shared), ticks = replay.view[1]-replay.view[0]
    assert.equal(frames[0].length,4608)
    assert.equal(frames[1].at(-2) & 192,0)
    assert.equal(decode(frames[2]).phase,0)
    assert.equal(frames.length,3+ticks)
    // Any moment can be shown, and the fight goes on from there as it did, also when played live from it.
    const shown = frames.slice(3), state = frame => { const {phase,hp,mobs,items,xp,levels} = decode(frame); return {phase,hp,items,xp,levels,mobs:mobs.map(({index,x,y,hp}) => [index,x,y,hp])} }
    for (const tick of [ticks-3,5,ticks >> 1]) {
      worker.onmessage({data:{seek:tick}})
      assert.deepEqual(state(frames.at(-1)),state(shown[tick-1]))
      clock.now += 300
      clock.wake()
      assert(frames.at(-1).equals(shown[tick]))
    }
    worker.onmessage({data:{seek:ticks >> 1}})
    worker.onmessage({data:{live:true}})
    for (let tick = ticks >> 1; tick < ticks; tick++) {
      for (const [at,message] of replay.events) if (at === replay.view[0]+tick) worker.onmessage({data:message})
      clock.now += 600
      clock.wake()
      assert(frames.at(-1).equals(shown[tick]),`live tick ${tick}`)
    }
    if (shared === setupLink) assert(shown.every((frame,i) => frame.equals(world.frames.at(i-ticks))))
    // A client can tell this fight from one played from its Start, and the next fight is that again.
    assert.equal(worker.replayWave().continued,true)
    worker.onmessage({data:{wave:1,setup:true}})
    clock.now += 600
    clock.wake()
    assert.equal(decode(frames.at(-1)).phase,0)
    worker.onmessage({data:start(1)})
    fight({step() { clock.now += 600; clock.wake(); return decode(frames.at(-1)) }, send:data => worker.onmessage({data})})
    assert.equal(worker.replayWave().continued,false)
  }

  // Also when it goes on from the last tick, where the fight has already ended.
  const {worker:ended} = await play(link)
  assert.equal(ended.replayWave().continued,false)
  ended.onmessage({data:{live:true}})
  assert.equal(ended.replayWave().continued,true)

  // A filled quiver is a 40th item, in format 3. Every other link keeps the older format.
  const format = text => zlib.inflateRawSync(Buffer.from(text,'base64url'))[0]
  assert.deepEqual([format(link),retry.attempt.gear.length],[2,39])
  const CROSSBOWS = 34681, BOLTS = 34696
  world.send({wave:1,setup:true})
  world.step()
  const ids = Array(40).fill(0)
  Object.assign(ids,{1:28951,3:CROSSBOWS,10:33595,11:20997,39:BOLTS})
  world.send({loadout:ids})
  world.step()
  const shots = () => world.frames.map(decode).flatMap(({shots,sounds}) => shots.filter(({source,id}) => source === 0 && id === 4439)
    .map(({delay,end}) => [delay,(end-46) % 5,sounds.filter(([id]) => id === 12648)]))
  world.frames.length = 0
  world.send(start(1))
  fight(world)
  assert(shots().length > 1)
  for (const shot of shots()) assert.deepEqual(shot,[41,0,[[12648,0]]])
  // Die and retry, so that the attempt itself begins with the quiver.
  world.send(start(1))
  fight(world)
  const dual = await encodeReplay(world.replay())
  assert.equal(format(dual),3)
  assert.deepEqual((await decodeReplay(dual)).attempt.gear,ids)
  assert.equal(await matches(dual),true)
  await play(dual)

  // One action a tick late changes the fight, and the frame hash says so.
  const late = setup.events.findIndex(([,m]) => m.attack !== undefined)
  const tampered = {...setup, events:setup.events.map(([t,m],i) => [i === late ? t+1 : t, m])}
  assert.equal(await matches(await encodeReplay(tampered)), false)

  // A wave that goes on from a clear depends on the one before it, so the link holds both and opens at the second.
  const run = live('?desktop&waves&setups&setupWave=1&seed=7')
  run.step()
  // One passive shaman and no warband, fought under Protect from Magic, so the wave clears.
  const layout = {npcs:[{type:'serpent-shaman',x:25,y:24,attackPattern:null}], player:null, countdown:false, reinforcements:'none'}
  run.send({prayer:21})
  run.send(start(1,{aggressive:false,preconstructed:layout}))
  assert.equal(fight(run).phase, 3)
  // A client can show another world between the two and come back to this one, which waits and plays on as if it had not.
  let key
  run.send({keyFrame:true},[{postMessage:data => { key = decode(Buffer.from(data)) }}])
  const last = run.step(), count = run.frames.length, shownWorld = ({phase,hp,items,xp,levels}) => ({phase,hp,items,xp,levels})
  assert.deepEqual(shownWorld(key),shownWorld(last))
  run.step()
  assert.equal(run.frames.length,count)
  run.send({paused:false})
  run.send(start(2))
  fight(run)
  // A layout goes into a link as text of the client's choosing.
  const swap = change => replay => ({...replay,events:replay.events.map(([t,m]) => [t,m.preconstructed ? {...m,preconstructed:change(m.preconstructed)} : m])})
  await assert.rejects(encodeReplay(run.replay()), /cannot store/)
  const both = swap(text => text === 'shaman' && layout)(await decodeReplay(await encodeReplay(swap(() => 'shaman')(run.replay()))))
  assert.equal(both.events.filter(([,m]) => m.wave).length, 2)
  assert.equal(both.events.find(([,m]) => m.wave === 2)[0], both.view[0])
  assert(await new Promise(resolve => replaying(data => resolve(data.matches)).onmessage({data:{check:both}})))

  // Averaged damage plays again too, with a layout that leaves nothing to chance.
  const arranged = {...layout, countdown:true, manticoreFirst:'r', warband:{x:25,y:24}}
  const contest = live('?desktop&waves&setups&setupWave=1&seed=7')
  for (let i = 0; i < 3; i++) contest.step()
  contest.send(start(1,{averaged:true,preconstructed:arranged,invocations:{relentless:3}}))
  assert.equal(fight(contest).phase, 4)
  const again = swap(() => arranged)(await decodeReplay(await encodeReplay(swap(() => 'arranged')(contest.replay()))))
  assert.deepEqual(again.events.find(([,m]) => m.wave)[1], start(1,{averaged:true,preconstructed:arranged,invocations:{relentless:3}}))
  assert(await new Promise(resolve => replaying(data => resolve(data.matches)).onmessage({data:{check:again}})))

  // Every choice of a Start survives a link.
  const messages = [start(12,{entrance:true,withoutAttacks:['shield','phases'],invocations:{mantimayhem:2,frailty:3}}), start(68,{invocations:undefined,south:true,aggressive:false}),
    {solPhase:3}, {quick:true}, {quick:true,prayers:1<<28|1}, {skipEntrance:true}, {target:[2,-4]}, {target:[2,-4],invertRun:true}].map(m => [0,JSON.parse(JSON.stringify(m))])
  assert.deepEqual((await decodeReplay(await encodeReplay({...setup, events:messages}))).events, messages)

  // Links carry only actions the format names, never arbitrary JSON.
  for (const message of [{note:'hi'}, start(1,{invocations:{unknown:1}}), start(1,{tutorial:'x'})])
    await assert.rejects(encodeReplay({...setup, events:[[0,message]]}), /cannot store/)
  for (const bad of ['not a link!','A',link.slice(0,-20),'']) {
    const ok = await decodeReplay(bad).then(() => matches(bad),error => { assert.equal(error.constructor.name,'ReplayError',bad); return false })
    assert.equal(ok,false)
  }
  console.log('Replays hold one attempt, rebuild from a fresh worker, play from its Start and can be played on')
})().catch(error => { console.error(error); process.exitCode = 1 })
