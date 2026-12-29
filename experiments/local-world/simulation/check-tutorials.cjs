// The runner's rules on a stand-in world, then the lessons in the production worker.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const sdk = path.resolve(__dirname,'../../../../osrs-sdk')
const esbuild = require(require.resolve('esbuild',{paths:[sdk]}))
const start = require('./worker-harness.cjs')

const {code} = esbuild.transformSync(fs.readFileSync(path.join(sdk,'src/sdk/Tutorial.ts'),'utf8'),{loader:'ts',format:'cjs'})
const sdkModule = {exports:{}}
new Function('module','exports','console',code)(sdkModule,sdkModule.exports,{warn(){}})
const {TutorialRunner,tile,npc,playerAt,walkingTo,prayerOn} = sdkModule.exports

// Prayer clicks queue at once and take effect on a world tick, as in the SDK.
function stage(callouts,pausing) {
  const prayers = ['Magic','Melee'].map(name=>({name,isActive:false,nextActiveState:null}))
  const player = {location:{x:0,y:0},destinationLocation:null,inventory:[],equipment:{},incomingProjectiles:[],
    prayerController:{findPrayerByName:name=>prayers.find(p=>p.name===name)}}
  const world = {player,tick:-1,npc:()=>undefined}
  const runner = new TutorialRunner(callouts,world,pausing)
  return {player,world,runner,prayers,
    // One frame: whether the world moved, and the card it shows.
    frame() {
      const held = runner.hold()
      if (!held) { world.tick++; runner.advance() }
      return [held ? 'held' : world.tick,runner.card?.text ?? null]
    }}
}
const texts = (s,n) => Array.from({length:n},()=>s.frame())

// A delay counts world ticks from the first tick its trigger held, even if it stops holding.
{
  const s = stage([{at:{when:playerAt(3,3),delay:2},text:'hook',timeout:2}])
  s.frame()
  s.player.location = {x:3,y:3}
  s.frame()
  s.player.location = {x:4,y:3}
  assert.deepEqual(texts(s,4),[[2,null],[3,'hook'],[4,'hook'],[5,null]])
}
// Paused frames count towards the timeout and not towards ticks. Same-tick callouts queue in file order.
{
  const s = stage([{at:{tick:1},pause:true,timeout:3,text:'a'},{at:{tick:1},pause:true,timeout:null,text:'b'},{at:{tick:2},text:'c'}])
  assert.deepEqual(texts(s,6),[[0,null],[1,'a'],['held','a'],['held','a'],['held','b'],['held','b']])
  const stale = s.runner.card.id-1
  s.runner.dismiss(stale)
  assert.equal(s.frame()[1],'b')
  s.runner.dismiss(stale+1)
  assert.deepEqual(s.frame(),[2,'c'])
}
// The default timeout is ten ticks. A newer callout replaces live advice, which then counts as closed.
{
  const s = stage([{id:'old',at:{tick:0},text:'old'},{at:{tick:4},text:'new'},{at:{after:'old',delay:1},text:'chained',timeout:null}])
  assert.deepEqual(texts(s,7).map(f=>f[1]),['old','old','old','old','new','new','chained'])
  const alone = stage([{at:{tick:0},text:'alone'}])
  assert.equal(texts(alone,20).filter(f=>f[1]).length,10)
}
// A pause resumes once every action holds at the same time. An undone click does not count.
{
  const s = stage([{at:{tick:0},pause:true,timeout:null,text:'both',doneWhen:[prayerOn('Magic'),walkingTo(5,5)]}])
  s.frame()
  s.prayers[0].nextActiveState = true
  assert.equal(s.frame()[0],'held')
  s.prayers[0].nextActiveState = false
  s.player.destinationLocation = {x:5,y:5}
  assert.equal(s.frame()[0],'held')
  s.prayers[0].nextActiveState = true
  assert.deepEqual(s.frame(),[1,null])
}
// Cards cover the chatbox unless a callout asks for the top.
{
  const s = stage([{at:{tick:0},text:'a',timeout:1},{at:{tick:1},text:'b',anchorPoint:'top'}])
  s.frame()
  assert.equal(s.runner.card.anchorPoint,'bottom')
  s.frame()
  assert.equal(s.runner.card.anchorPoint,'top')
}
// Nothing to prompt: done already, or no target left. Either way the chain goes on.
{
  const s = stage([{id:'a',at:{tick:0},pause:true,text:'done',doneWhen:[walkingTo(0,0)]},
    {id:'b',at:{after:'a'},pause:true,text:'gone',highlight:[npc('x')]},{at:{after:'b'},text:'next',highlight:[npc('x'),tile(1,1)]}])
  assert.deepEqual(texts(s,3),[[0,null],[1,null],[2,'next']])
  assert.deepEqual(s.runner.card.targets,[{kind:'tile',x:1,y:1}])
}
// Without pausing the world runs on and skippable steps stay hidden, but an ending still stops it.
{
  const s = stage([{id:'a',at:{tick:0},pause:true,ifLive:'skip',text:'a'},{at:{after:'a'},pause:true,text:'b'},
    {at:{tick:3},end:'pass',text:'first'},{at:{tick:3},end:'fail',text:'second'},{at:{tick:4},text:'cancelled'}],false)
  assert.deepEqual(texts(s,5),[[0,null],[1,'b'],[2,'b'],[3,'first'],['held','first']])
  s.runner.dismiss(s.runner.card.id)
  assert.deepEqual(texts(s,2),[[4,null],[5,null]])
}
assert.throws(()=>stage([{at:{tick:0},pause:true,text:'x',doneWhen:[playerAt(1,1)]}]),/running world/)
assert.throws(()=>stage([{at:{after:'nope'},text:'x'}]),/unknown id/)

const MAGIC=21, RANGE=22, MELEE=23
// A frame without its card, to compare worlds.
const worldOf = frame => {
  const {card,...world} = frame
  return {...world,player:world.player.toString('hex'),bytes:world.bytes.toString('hex')}
}
/** Play a lesson by doing only what each card asks, after waiting on paused cards. */
function play(id,{wait=0,skip,solo=true,world=start('?desktop&waves'),pausing=true,ticks=60}={}) {
  world.send({tutorialPause:pausing})
  world.send({wave:10,tutorial:id})
  const live=[], cards=[]
  let shown, waited=0, soloAt
  for (let i=0; live.length<ticks; i++) {
    assert(i<5000)
    const frame = world.step(), {card} = frame
    assert.equal(Boolean(card?.held),Boolean(card?.paused && card.id===shown))
    if (!card?.held) live.push(worldOf(frame))
    if (card && card.id!==shown) { cards.push(card); waited = 0 }
    shown = card?.id
    if (card?.end) return {live,cards,end:card.end,world,frame}
    if (card && waited++ === wait) {
      const [kind,x,y] = card.targets.find(([kind])=>kind!=='npc') ?? []
      if (cards.length-1===skip || !kind) world.send({dismiss:card.id})
      else if (kind==='tile') world.send({target:[x-1822,3108-y]})
      else world.send({prayer:x})
      if (card.text.startsWith('Now without')) soloAt = frame.ticks
    }
    // Range is on from the last prompt. The solo shots launch 5 to 8 ticks later.
    const next = frame.ticks+1-soloAt
    if (solo && next>5 && next<9) world.send({prayer:{6:MAGIC,7:RANGE,8:MELEE}[next]})
  }
  return {live,cards,world}
}

for (const [id,count] of [['shaman-shuffle',3],['javelin-offtick',9]]) {
  const quick = play(id), slow = play(id,{wait:40})
  assert.equal(quick.end,'pass')
  assert.equal(quick.cards.length,count)
  assert.equal(quick.frame.hp,99)
  // Waiting at every prompt changes nothing the world does.
  assert.deepEqual(slow.live,quick.live)
  // Neither does a retry, whatever came before it.
  const retry = play(id,{world:slow.world})
  assert.deepEqual(retry.live.slice(1),quick.live.slice(1))
  // The last lesson's dismissal reaches the next attempt too late to close its card.
  assert(retry.cards.every(({id})=>slow.cards.every(card=>card.id!==id)))
}
// Every prompted and every unprompted prayer matters, even when the unprayed hit rolls 0.
for (const skip of [1,2,3,4,6]) assert.equal(play('javelin-offtick',{skip}).end,'fail')
assert.equal(play('javelin-offtick',{solo:false}).end,'fail')
// The pillar hides the starting tile, so closing the first card and walking over later still works.
{
  const idle = play('javelin-offtick',{skip:0,ticks:25})
  assert.deepEqual([idle.end,idle.live.some(frame=>frame.shots.length)],[undefined,false])
  idle.world.send({target:[-7,-4]})
  let frame
  do frame = idle.world.step(); while (!frame.card)
  assert.match(frame.card.text,/javelin fires next tick/)
  idle.world.send({dismiss:frame.card.id})
  assert.equal(idle.world.step().card.end,'fail')
}
assert(!play('shaman-shuffle').live.some(frame=>frame.shots.length))
// Opting out keeps the wave moving, with the overview and the unprompted round but no flick prompts.
assert.deepEqual(play('javelin-offtick',{pausing:false}).cards.map(({paused,end})=>[paused,end]),[[false,undefined],[true,'fail']])
// One worker plays the lessons in any order, and an ordinary
// wave afterwards gets the gear from setup, no card and its own lineup.
{
  const world = start('?desktop&waves')
  for (const id of ['javelin-offtick','shaman-shuffle','javelin-offtick']) {
    const swapped = play(id,{world}), alone = play(id)
    assert.equal(swapped.end,'pass')
    assert.deepEqual(swapped.live.slice(1),alone.live.slice(1))
  }
  for (const start of [{wave:10},{wave:10,tutorial:'nope'}]) {
    play('shaman-shuffle',{world})
    world.send(start)
    const frames = Array.from({length:12},()=>world.step())
    assert(frames.every(({card})=>!card))
    assert.notEqual(frames.at(-1).mobs.length,2)
  }
}
// The hotkey lesson asks for each tab in turn and passes on opening it or skipping. Another tab, or
// one opened before its card asked, does not count. Its NPCs never attack.
for (const skip of [false,true]) {
  const world = start('?desktop&waves')
  world.send({wave:10,tutorial:'calibrating-hotkeys'})
  world.send({tab:4})
  const asked = [], mobs = []
  let frame, waited = 0
  for (let i=0; i<200; i++) {
    frame = world.step()
    const {card} = frame
    if (!card) continue
    if (card.end) break
    assert(!card.paused && !card.targets.length)
    mobs.push(frame.mobs.map(({x,y})=>[x,y]))
    if (asked.at(-1)!==card.asksKey) { asked.push(card.asksKey); waited = 0 }
    if (++waited===1) world.send({tab:card.asksKey===2 ? 4 : 2})
    if (waited===15) world.send(skip ? {dismiss:card.id} : {tab:card.asksKey})
  }
  assert.deepEqual(asked,[4,2,3,5,0])
  assert.equal(frame.card.end,'pass')
  assert.equal(frame.hp,99)
  assert.equal(mobs[0].length,4)
  assert(mobs.every(at=>JSON.stringify(at)===JSON.stringify(mobs[0])))
}
console.log('Tutorial triggers, pauses, timeouts, chaining, opt-out, every lesson and swapping passed')
