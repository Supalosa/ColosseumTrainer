const assert = require('node:assert/strict')
const vm = require('node:vm')
const {buildOptions} = require('../build-worker.cjs')
const SHADOW = 27275, TWISTED = 20997, VENATOR = 27610, SCYTHE = 22325
const shots = {[SHADOW]:2126,[TWISTED]:1120,[VENATOR]:2291}
const slots = {[TWISTED]:3,[VENATOR]:0,[SCYTHE]:2}

/** Attack a passive enemy due east, walking. */
function approach(weapon, distance, tier) {
  const arena = require('./worker-harness.cjs')('?desktop&waves')
  arena.math.random = () => 0.3
  if (weapon in slots) arena.step({equip:slots[weapon],item:weapon})
  arena.send({run:true}) // Turn it off.
  arena.send({wave:11,aggressive:false,invocations:tier ? {myopia:tier} : {},preconstructed:{
    player:{x:22,y:24},countdown:false,reinforcements:'none',
    npcs:[{type:'serpent-shaman',x:22+distance,y:24,attackPattern:null}]}})
  let frame = arena.step()
  while (!frame.mobs.length) frame = arena.step()
  const [{index,x}] = frame.mobs
  arena.send({attack:index})
  return () => {
    frame = arena.step()
    assert.equal(frame.mobs[0].x,x)
    return frame
  }
}
/** Ticks before the first shot, and the distance it is fired from. */
function firstShot(weapon, distance, tier) {
  const step = approach(weapon,distance,tier)
  for (let tick=0; tick<12; tick++) {
    const shot = step().shots.find(({id,source})=>id===shots[weapon] && source===0)
    if (shot) return [tick,shot.toX-shot.x]
  }
}

// Each weapon's range without Myopia, then at tiers I to III. The Shadow is on Longrange.
for (const [weapon,ranges] of [[SHADOW,[10,8,6,4]],[TWISTED,[10,8,6,4]],[VENATOR,[6,4,2,1]]])
  ranges.forEach((range,tier) => {
    const label = `${weapon} at tier ${tier}`
    // In range it attacks at once from where it stands. Each step takes a tick, and the last one ends in an attack.
    assert.deepEqual(firstShot(weapon,range,tier),[0,range],label)
    if (range===10) return // From further away the enemy walks too.
    assert.deepEqual(firstShot(weapon,range+1,tier),[0,range],label)
    assert.deepEqual(firstShot(weapon,range+2,tier),[1,range],label)
  })

// Melee is the same with and without it: the Scythe hits from the next tile and walks from further away.
{
  const damage = (distance,tier) => {
    const step = approach(SCYTHE,distance,tier)
    return Array.from({length:8},()=>step().mobs[0].hits)
  }
  for (const distance of [1,2,3]) {
    assert(damage(distance,0).flat().length)
    assert.deepEqual(damage(distance,3),damage(distance,0))
  }
  assert.notDeepEqual(damage(3,0),damage(1,0))
}

// The worker has no halberd, autocast staff or combat spellbook, so ask the player class for those ranges.
async function otherWeapons() {
  const options = buildOptions('ranges.js')
  const sdk = '../../../osrs-sdk/src/'
  delete options.entryPoints
  const {outputFiles:[{text}]} = await require(require.resolve('esbuild',{paths:[options.tsconfig]})).build({
    ...options,write:false,globalName:'ranges',stdin:{resolveDir:options.absWorkingDir,loader:'ts',contents:`
      export {ColosseumPlayer} from '../../src/content/colosseum/js/ColosseumPlayer'
      export {Myopia} from '../../src/content/colosseum/js/invocations/Myopia'
      export {NoxiousHalberd} from '${sdk}content/weapons/NoxiousHalberd'
      export {KodaiWand} from '${sdk}content/weapons/KodaiWand'
      export {Blowpipe} from '${sdk}content/weapons/Blowpipe'
      export {IceBarrageSpell} from '${sdk}sdk/weapons/IceBarrageSpell'
      export {AttackStyle,AttackStylesController} from '${sdk}sdk/AttackStylesController'`}})
  const context = vm.createContext({URL,location:new URL('http://127.0.0.1/'),navigator:{userAgent:'offline'},performance})
  context.self = context
  vm.runInContext(text+';self.ranges = ranges',context)
  const {ColosseumPlayer,Myopia,NoxiousHalberd,KodaiWand,Blowpipe,IceBarrageSpell,AttackStyle,AttackStylesController} = context.ranges
  const byTier = (weapon,manualSpellCastSelection=null,style) => {
    if (style) AttackStylesController.controller.setWeaponAttackStyle(weapon,style)
    return [0,1,2,3].map(tier => Object.assign(Object.create(ColosseumPlayer.prototype),{
      equipment:{weapon},manualSpellCastSelection,region:{invocations:tier ? [new Myopia({},tier)] : []}}).attackRange)
  }
  const kodai = new KodaiWand()
  assert.deepEqual(byTier(new NoxiousHalberd()),[2,2,2,2])
  assert.deepEqual(byTier(kodai,null,AttackStyle.AUTOCAST),[10,8,6,4])
  assert.deepEqual(byTier(kodai,new IceBarrageSpell()),[10,10,10,10])
  assert.deepEqual(byTier(kodai,null,AttackStyle.ACCURATE),[1,1,1,1]) // bashing with it
  assert.deepEqual(byTier(new Blowpipe(),null,AttackStyle.RAPID),[5,3,1,1])
  assert.deepEqual(byTier(new Blowpipe(),null,AttackStyle.LONGRANGE),[7,5,3,1])
}

otherWeapons().then(() => console.log('Myopia ranges, approach, autocast, manual casts and melee passed'))
