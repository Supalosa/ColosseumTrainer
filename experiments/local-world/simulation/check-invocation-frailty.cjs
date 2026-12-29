const assert = require('node:assert/strict')
const vm = require('node:vm')
const {buildOptions} = require('../build-worker.cjs')
const esbuild = require(require.resolve('esbuild',{paths:[__dirname+'/../../../../osrs-sdk']}))
const BREW = {eat:17,item:6685}, COMBAT = {eat:24,item:23685}, RANGING = {eat:25,item:23733} // the potions cost 10 Hitpoints

// In the worker: Hitpoints over the countdown and spawn, then a brew at 20 below the maximum, and a second one.
function wave(invocations) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => 0.999
  arena.send({wave:1,aggressive:false,invocations})
  const frames = Array.from({length:6},()=>arena.step())
  assert.deepEqual(frames.map(frame=>frame.mobs.length>0),[false,false,false,false,false,true])
  assert.deepEqual(frames[5].sounds,[])
  const drink = data => { const {hp} = arena.step(data); arena.step(); arena.step(); return hp }
  return [frames[4].hp,frames[5].hp,drink(COMBAT),drink(RANGING),drink(BREW),drink({...BREW,item:6687})]
}
// The brew heals 16, from level 99: 14 at tier II if it used the maximum.
assert.deepEqual(wave({}),[99,99,89,79,95,111])
assert.deepEqual(wave({frailty:1}),[99,90,80,70,86,90])
assert.deepEqual(wave({frailty:2}),[99,80,70,60,76,80])
assert.deepEqual(wave({frailty:3}),[99,60,50,40,56,60])

// The other ways to heal, on a player outside a wave.
async function healing() {
  const options = buildOptions('test.js')
  delete options.entryPoints
  const {outputFiles} = await esbuild.build({...options,write:false,stdin:{
    resolveDir:__dirname, contents:`
      export {ColosseumPlayer} from '../../../src/content/colosseum/js/ColosseumPlayer'
      export {Frailty} from '../../../src/content/colosseum/js/invocations/Frailty'
      export {Mob,Random,Settings} from './waves-headless'
      export {DeserializePlayerStats} from '../../../../osrs-sdk/src/sdk/PlayerStats'
      export {TestRegion} from '../../../../osrs-sdk/src/sdk/testing/TestRegion'
      export {Shark} from '../../../../osrs-sdk/src/content/items/Shark'
      export {Blowpipe} from '../../../../osrs-sdk/src/content/weapons/Blowpipe'
      export {BloodBarrageSpell} from '../../../../osrs-sdk/src/sdk/weapons/BloodBarrageSpell'
    `
  },format:'cjs'})
  const context = {navigator:{userAgent:'offline'},module:{exports:{}},performance:{now:()=>0}}
  context.self = context
  vm.runInNewContext(outputFiles[0].text,context)
  const sdk = context.module.exports
  sdk.Settings.player_stats = sdk.DeserializePlayerStats(null)
  sdk.Random.setRandom(()=>0.001) // accurate

  function after(tier,hp,heal) {
    const region = new sdk.TestRegion(24,24)
    region.world = {getReadyTimer:0}
    const player = new sdk.ColosseumPlayer(region,{x:3,y:8})
    region.addPlayer(player)
    region.invocations = tier ? [new sdk.Frailty(region,tier)] : []
    player.currentStats.hitpoint = hp
    heal(player,region)
    return player.currentStats.hitpoint
  }
  const shark = player => new sdk.Shark().eat(player)
  assert.deepEqual([[0,75],[0,85],[0,105],[1,69],[1,75],[3,39],[3,55],[3,60],[3,70]].map(([tier,hp])=>after(tier,hp,shark)),
    [95,99,105,89,90,59,60,60,70])

  const regenerate = player => { for (let i=0; i<100; i++) player.regenTimer.regen() }
  assert.deepEqual([[0,98],[0,99],[0,100],[3,59],[3,60],[3,61]].map(([tier,hp])=>after(tier,hp,regenerate)),
    [99,99,99,60,60,60])

  // Blood Barrage and the blowpipe special heal from a hit large enough to pass the maximum.
  const strike = attack => (player,region) => {
    const mob = new sdk.Mob(region,{x:6,y:8})
    region.addMob(mob)
    sdk.Random.setRandom((roll => () => (roll = roll===0.001 ? 0.999 : 0.001))(0.999)) // accurate, then a large hit
    attack(player,mob)
  }
  const barrage = strike((player,mob)=>new sdk.BloodBarrageSpell().cast(player,mob))
  const blowpipe = strike((player,mob)=>new sdk.Blowpipe().specialAttack(player,mob))
  for (const heal of [barrage,blowpipe])
    assert.deepEqual([after(0,59,heal)>60,after(0,98,heal),after(3,59,heal)],[true,99,60])

  // Redemption heals a quarter of the Prayer level, even past the Hitpoints level.
  const redemption = level => player => {
    player.stats.hitpoint = level
    player.prayerController.isPrayerActiveByName = name => name==='Redemption'
    player.prayerController.checkRedemption(player)
  }
  assert.deepEqual([after(0,2,redemption(20)),after(3,2,redemption(20)),after(3,9,redemption(99))],[26,12,33])
}

healing().then(()=>console.log('Frailty maximum, cut at the wave start and capped healing passed'))
