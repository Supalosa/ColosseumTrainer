import {arceuus} from './arceuus'
import {ScytheOfVitur} from '../../../../osrs-sdk/src/content/weapons/ScytheOfVitur'
import {PoweredStaff} from '../../../../osrs-sdk/src/sdk/weapons/PoweredStaff'
import {AttackStyle} from '../../../../osrs-sdk/src/sdk/AttackStylesController'
import {FremennikWarbander} from '../../../src/content/colosseum/js/mobs/FremennikWarband'
import {WavesRegion} from '../../../src/content/colosseum/js/WavesRegion'
import {HealingTotem} from '../../../src/content/colosseum/js/mobs/HealingTotem'
import {SolHeredit,SolAnimations} from '../../../src/content/colosseum/js/mobs/SolHeredit'
import {LaserOrb} from '../../../src/content/colosseum/js/entities/LaserOrb'
import {SolarFlareOrb} from '../../../src/content/colosseum/js/entities/SolarFlareOrb'
import {SolGroundSlam} from '../../../src/content/colosseum/js/entities/SolGroundSlam'
import {GraphicsObject} from './sol'
import {effects} from './effects'
import {serpentEndCycle} from '../../../src/content/colosseum/js/mobs/SerpentShaman'
import {shockwaveEndCycle} from '../../../src/content/colosseum/js/mobs/ShockwaveColossus'
import {scheduleSound,sound,SoundCache} from '../headless'
import {COLOSSEUM_ASSETS} from '../../../src/assets'
import {Manticore} from '../../../../osrs-sdk/src/content/mobs/Manticore'
import type {Mob} from '../../../../osrs-sdk/src/sdk/Mob'
import type {Unit} from '../../../../osrs-sdk/src/sdk/Unit'
import type {Player} from '../../../../osrs-sdk/src/sdk/Player'
import {CACHE_ASSETS} from '../../../../osrs-sdk/src/assets/CacheAssets'
import {clientEffects} from './client-effects'

// A client index identifies one particular spawn, even if the trainer adds
// reinforcements at the front of the list or removes an NPC mid-wave.
const firstFlareIndex = 32000
const seatedIndex = firstFlareIndex-1, firstCrystalIndex = seatedIndex-4
const byIndex = new Map<number,Mob>()
const indices = new WeakMap<Unit,number>()
let nextIndex = 1
/** Number NPCs from 1 again. Each attempt starts with no NPCs on the client. */
export function resetIndices() {
  byIndex.clear()
  nextIndex = 1
}
export const unitIndex = (unit:Unit) => indices.get(unit) ?? 0
const animations = new WeakMap<Unit,number>()

const weaponSpots = new WeakMap<Unit,number>()
const shieldBashes = new WeakSet<Unit>()
export function watchAnimations(unit:Unit) {
  unit.setAnimationListener({
    async animationChanged(id) { animations.set(unit,id) },
    spotAnimChanged(spots) {
      const spot = spots.find(s=>s.channel==='weapon-attack')
      if (spot?.id === CACHE_ASSETS.spotAnims.dinhsBulwarkGlow.id) {
        // Traced: Shield Bash puts its graphic in slot 1 and sends its sound to the area.
        clientEffects.playerGraphic(spot.id,1,0,0)
        clientEffects.areaSound(CACHE_ASSETS.sounds.dinhsBulwarkAttack.id,unit.location,5,0)
        shieldBashes.add(unit)
      } else if (spot) weaponSpots.set(unit,spot.id)
    },
    modelChanged() {}
  })
}

export function takeAnimation(unit:Unit) {
  const id = animations.get(unit)
  animations.delete(unit)
  return id ?? -1
}

export function attack(player:Player, index:number) {
  const mob = byIndex.get(index)
  if (mob && mob.region === player.region && !mob.isDying() && mob.canBeAttacked() && mob.visible())
    player.setAggro(mob)
}

export function targetIndex(player:Player) {
  return player.aggro ? indices.get(player.aggro) ?? -1 : -1
}

// While a tutorial holds the world, its last hits must not land again each frame.
let held = false
export function holdWorld(stopped:boolean) { held = stopped }
const struck = (unit:Unit) => !held && unit.lastHitAgo === 0

// The SDK resolves prayer protection and damage before setting lastHitAgo.
// Keep simultaneous hits separate, including zero-damage blocks.
function landed(unit:Unit) {
  if (!struck(unit)) return []
  return unit.incomingProjectiles.filter(p => p.remainingDelay === 0 && p.damage >= 0 &&
    !(p.options.cancelOnDeath && p.from?.isDying()))
}
export const hits = (unit:Unit) => landed(unit).map(p=>p.damage)

// Marks an NPC's hit as the most the player's attack could deal. Damage never reaches it, and 65535 stays no hit.
const MAX_HIT = 0x4000
let marked:number[] = []
/** The last frame without its maximum hits marked, as frames were before the mark. Replays hash this, so older ones still match. */
export function unmarked(frame:Uint8Array) {
  const plain = frame.slice()
  for (const offset of marked) plain[offset] &= ~(MAX_HIT >> 8)
  return plain
}
/** The type and value of each hitsplat: venom, damage or a block. */
export const hitsplats = (unit:Unit) =>
  landed(unit).map(p => [p.attackStyle === 'venom' ? 65 : p.damage ? 16 : 12,p.damage])

// Traced: the hit that kills a manticore also sends sound 599 to the player.
// The client plays its area hit sound (600).
const MANTICORE_DEATH = 599
function manticoreSounds(mobs:Mob[]) {
  for (const mob of mobs)
    if (mob instanceof Manticore && hits(mob).length && mob.currentStats.hitpoint <= 0) sound(MANTICORE_DEATH)
}

// The trainer uses semantic action indices, while the client expects cache sequences.
type Definition = typeof COLOSSEUM_ASSETS.npcs
const npcDefinitions = new Map<number, Definition[keyof Definition]["animations"]>(Object.values(COLOSSEUM_ASSETS.npcs).map(def=>[def.id,def.animations] as const))
function npcAnimation(mob:Mob, id:number) {
  const pose = takeAnimation(mob)
  const anim = npcDefinitions.get(id)
  if (!anim) return -1
  if (pose < 0) {
    // An attack or death takes priority over a same-tick block.
    return struck(mob) && 'defend' in anim && !mob.isDying() ? anim.defend : -1
  }
  if (mob instanceof SolHeredit) {
    // The manifest orders these by semantic pose. Its final two keys
    // refer to the death and landing sequences respectively.
    const sol = COLOSSEUM_ASSETS.npcs.solHeredit.animations
    switch (pose) {
      case SolAnimations.Land: return sol.death
      case SolAnimations.Death: return sol.attackAlt5
      case SolAnimations.SpearSlow: return sol.attack
      case SolAnimations.Grapple: return sol.attackAlt1
      case SolAnimations.Shield: return sol.attackAlt2
      case SolAnimations.TripleAttackLong: return sol.attackAlt3
      case SolAnimations.TripleAttackShort: return sol.attackAlt4
      default: return -1
    }
  }
  if (pose === mob.deathAnimationId) return anim.death
  if ('tripleCharge' in anim) return pose === 2 ? anim.tripleCharge : anim.tripleThrow
  if ('rangeAttack' in anim) return pose === 2 ? anim.rangeAttack : anim.artilleryAttack
  if ('spawn' in anim && pose === 5) return anim.spawn
  if ('heal' in anim && pose === 4) return anim.heal
  if ('defend' in anim && pose !== mob.attackAnimationId) return anim.defend
  return anim.attack
}

function shots(player:Player) {
  const records:number[] = []
  let scythePlayed = false
  const shieldBash = shieldBashes.delete(player)
  // The game client owns the visual lifetime. Drain the SDK's newly
  // launched graphics once, leaving its hit resolution queues intact.
  for (const {projectile:p,startLocation} of player.region.projectileGraphics.splice(0)) {
    const v = p.options.visuals
    // Revision 243 sends one sound 2524 on the swing tick. The SDK
    // attaches it to all three damage rolls, even on the same target.
    if (p.options.sound && !(scythePlayed && p.weapon instanceof ScytheOfVitur) && !(shieldBash && p.from === player)) {
      SoundCache.play(p.options.sound)
      if (p.weapon instanceof ScytheOfVitur) scythePlayed = true
    }
    // Keep visual launch timing separate from the SDK's damage tick.
    let start = v.startCycleOffset ?? (v.visualDelayTicks ?? 0)*30
    if (v.projectileSound) scheduleSound(()=>SoundCache.play(v.projectileSound!),start*20)
    if (v.hidden || !v.spotAnim) continue
    let end = v.endCycleOffset ?? p.totalDelay*30 - (v.hitEarlyCycleOffset ?? (v.visualHitEarlyTicks ?? 0)*30)
    if (v.impactSound) scheduleSound(()=>SoundCache.play(v.impactSound!),end*20)
    const sfx = COLOSSEUM_ASSETS.sounds
    const gfx = COLOSSEUM_ASSETS.spotAnims
    // Protection can zero the damage of an accurate cast without suppressing its impact.
    const accurate = p.weapon?.lastHitHit
    let impact = 0
    switch (v.spotAnim.id) {
      case 1272: impact = 157; break
      case 2126:
        start = 56
        // Traced from 85 Tumeken's shadow hits. No misses were recorded.
        if (accurate) {
          end = 72 + 10*p.distance
          impact = 2127
          sound(1460,end)
        }
        break
      case gfx.fremennikSeerProjectile.id:
        sound(sfx.fremennikSeerCast.id)
        if (accurate) impact = gfx.fremennikSeerImpact.id
        break
      case gfx.javelinColossusProjectile.id:
        if (accurate) sound(sfx.javelinColossusAttack.id,end)
        break
      case gfx.serpentShamanProjectile.id:
        end = serpentEndCycle(p.distance)
        if (accurate) {
          impact = gfx.serpentImpact.id
          sound(sfx.serpentImpact.id,end)
        }
        break
      case gfx.shockwaveColossusProjectile.id:
        end = shockwaveEndCycle(p.distance)
        if (accurate) impact = gfx.shockwaveImpact.id
        sound(sfx.shockwaveImpact.id,end)
        break
      case gfx.javelinArtilleryTarget.id:
        sound(sfx.javelinArtillery.id)
        break
      case gfx.javelinColossusArtilleryExplosion.id: {
        // Traced: area sound 8352 (radius 15) at the landing tile.
        const tile = p.to as {x:number,y:number}
        if (Math.max(Math.abs(player.location.x-tile.x),Math.abs(player.location.y-tile.y)) <= 15) sound(8352)
        break
      }
    }
    const to = 'location' in p.to ? p.to.location : p.to
    const centre = 'location' in p.to ? (p.to.size-1)/2 : 0
    records.push(v.spotAnim.id,start,Math.max(start+1,end),
      p.from === player ? 0 : indices.get(p.from) ?? -1,
      p.to === player ? 0 : 'location' in p.to ? indices.get(p.to) ?? -1 : -1,
      1798+Math.round(startLocation.x),Math.round(3132-startLocation.y),Math.round(1798+to.x+centre),Math.round(3132-to.y+centre),impact)
  }
  return records
}

// Sol has a separate variable-length footer. Ground effects are independent
// of actor tracking and can cover more than 255 tiles in a single update.
function solFrame(player:Player, boss:SolHeredit|undefined) {
  const data:number[] = []
  const word = (value:number) => data.push(value>>>8,value&255)
  const text = (value:string) => {
    const bytes = new TextEncoder().encode(value)
    word(bytes.length)
    data.push(...bytes)
  }
  text(boss?.overheadText ?? '')
  text(boss?.combatMessage ?? '')
  const tile = ({x,y}:{x:number,y:number}) => { word(1798+x); word(3132-y) }
  const entities = player.region.entities
  for (let i=entities.length-1; i>=0; i--) {
    const e = entities[i]
    if (e instanceof GraphicsObject) {
      word(e.spotAnimId)
      tile(e.location)
      const pool = e.spotAnimId === COLOSSEUM_ASSETS.spotAnims.sandPool.id
      word(pool ? 30 : e.options.delay ?? 0)
      word(pool ? 0 : Math.round((e.options.height ?? 0)*128))
      entities.splice(i,1)
    } else if (e instanceof SolGroundSlam && e.age===1) {
      // Zone graphics arrive three ticks after the pose, one tick after
      // the simulation creates the hazard. Each square ring adds two cycles.
      const centre = (e.from.size-1)/2
      const radius = Math.max(Math.abs(e.location.x-e.from.location.x-centre),
        Math.abs(e.location.y-e.from.location.y+centre))
      // Cosmetic variation must not advance the combat RNG.
      word(COLOSSEUM_ASSETS.spotAnims.solDust.id + (e.location.x*17+e.location.y*7+(boss?.tickNumber ?? 0))%3)
      tile(e.location)
      word(2*radius)
      word(0)
    }
  }
  word(data.length)
  return data
}

// XP belongs to the session. A wave reset replaces the SDK player, but the
// client keeps its skill totals. Carry fractional awards between attacks.
const skills = ['attack','defence','strength','range','magic'] as const
export const experience = new Map<string,number>()
function collectXp(player:Player) {
  // The headless SDK leaves the attack's awards on the player in place of
  // sending them to a canvas. Drain once, including multi-hit weapons.
  const weapon = player.equipment.weapon
  const defensiveCast = weapon instanceof PoweredStaff && weapon.attackStyle() === AttackStyle.LONGRANGE
  for (const {skill,xp} of player.xpDrops) {
    if (xp <= 0) continue
    // The SDK has already applied the individual target's bonus. Use
    // exact thirds for HP and the recorded defensive powered-staff split
    // (4/3 Magic, 1 Defence per damage instead of the SDK's 2 each).
    let award = xp
    if (skill === 'hitpoint') award = xp / 1.33 * 4 / 3
    else if (defensiveCast && skill === 'magic') award = xp * 2 / 3
    else if (defensiveCast && skill === 'defence') award = xp / 2
    // Keep tenths per hitsplat before summing. Only the displayed total
    // is whole XP. Avoid losing a tenth to floating-point roundoff.
    const tenths = Math.floor(award * 10 + 1e-8)
    const previous = Math.round((experience.get(skill) ?? 0) * 10)
    experience.set(skill,(previous + tenths) / 10)
  }
  player.clearXpDrops()
}
function totalXp(skill:string) {
  return Math.min(200_000_000,13_034_431+Math.floor(experience.get(skill) ?? 0))
}

export function withNpcs(frame:Uint8Array, player:Player, mobs:Mob[], wave:number, phase:string, ticks:number, ground:number[], tutorial:number[]=[], effectsData:number[]=[]) {
  byIndex.clear()
  // Allocate slots before resolving any launch on a spawn tick.
  for (const mob of mobs) {
    let index = indices.get(mob)
    if (!index) {
      index = nextIndex++
      if (nextIndex === firstCrystalIndex) nextIndex = 1
      indices.set(mob,index)
      watchAnimations(mob)
    }
    byIndex.set(index,mob)
  }
  const sol = wave===12 ? solFrame(player,mobs.find(m=>m instanceof SolHeredit) as SolHeredit|undefined) : []
  const flares = phase==='active' ? player.region.entities.filter(e=>e instanceof SolarFlareOrb) : []
  const crystals = player.region.entities.filter(e=>e instanceof LaserOrb)
  const spells = arceuus(player)
  const seated = player.region instanceof WavesRegion && player.region.entranceTicks>2 ? player.region.entranceTicks : 0
  const count = mobs.length+flares.length+crystals.length+Number(!!seated)+Number(!!spells.thrall)
  const projectiles = shots(player)
  manticoreSounds(mobs)
  const trailer = effects(player,weaponSpots.get(player) ?? -1)
  weaponSpots.delete(player)
  marked = []
  const out = new Uint8Array(frame.length + trailer.length*2 + skills.length*4 + 7 + projectiles.length*2 + 1 + ground.length*2 + 2 + 32*count + sol.length + tutorial.length + effectsData.length + 3)
  out.set(frame)
  const data = new DataView(out.buffer)
  let offset = frame.length
  for (const value of trailer) {
    data.setUint16(offset,value)
    offset += 2
  }
  collectXp(player)
  if (spells.xp) experience.set('magic',(experience.get('magic') ?? 0)+spells.xp)
  // Ended waves keep sending snapshots without advancing the world.
  // A cast, its pose and its XP are emitted only once.
  spells.result = 0
  // HP already has a little-endian UPDATE_STAT packet at the start of the frame.
  data.setUint32(0,totalXp('hitpoint'),true)
  for (const skill of skills) {
    data.setUint32(offset,totalXp(skill))
    offset += 4
  }
  const {attack,defence,strength,range,magic} = player.currentStats
  out.set([attack,defence,strength,range,magic],offset)
  data.setUint16(offset+5,ticks)
  offset += 7
  for (const value of projectiles) {
    data.setUint16(offset,value)
    offset += 2
  }
  out[offset++] = projectiles.length/10
  // Ground items, three words each, then their count.
  for (const value of ground) {
    data.setUint16(offset,value)
    offset += 2
  }
  data.setUint16(offset,ground.length/3)
  offset += 2
  for (const mob of mobs) {
    const index = indices.get(mob)!
    const id = (mob.constructor as typeof Mob & {NPC_ID:number}).NPC_ID
    if (!Number.isInteger(id)) throw Error('Missing Colosseum NPC definition')
    const facing = mob instanceof FremennikWarbander ? mob.facingTarget : mob.aggro
    const damage = landed(mob)
    const orbs = ['first-orb','second-orb','third-orb'].map(channel =>
      mob.spotAnims.find(spot=>spot.channel===channel)?.id ?? -1)
    // Trainer and client both anchor large NPCs at the south-west tile.
    for (const value of [index,id,1798+mob.location.x,3132-mob.location.y,npcAnimation(mob,id),
      mob.currentStats.hitpoint,mob.stats.hitpoint,...Array.from({length:4},(_,i)=>damage[i]?.damage ?? -1),
      held ? 0 : mob.healed,
      // 0 faces nothing, 1 the player, and anything higher the NPC with that index plus one.
      mob instanceof HealingTotem && !mob.isDying() ? (indices.get(mob.enemy) ?? -1)+1
        : Number(facing === player && !mob.isDying() && !player.isDying()),...orbs]) {
      data.setUint16(offset,value)
      offset += 2
    }
    for (const [i,hit] of damage.slice(0,4).entries()) {
      if (hit.from !== player || !hit.isMaxHit) continue
      const at = offset-18+2*i
      data.setUint16(at,hit.damage | MAX_HIT)
      marked.push(at)
    }
  }
  // Native NPCs provide interpolation and the cache's model scale. Keep
  // these non-combat actors out of targeting, XP and wave completion.
  for (const [slot,flare] of flares.entries()) {
    const {x,y} = flare.location
    for (const value of [firstFlareIndex+slot,12826,1798+x,3132-y,-1,0,0,-1,-1,-1,-1,0,0,-1,-1,-1]) {
      data.setUint16(offset,value)
      offset += 2
    }
  }
  for (const [slot,crystal] of crystals.entries()) {
    const {location:{x,y},animation} = crystal
    crystal.animation = null
    for (const value of [firstCrystalIndex+slot,LaserOrb.NPC_ID,1798+x,3132-y,animation ?? -1,0,0,-1,-1,-1,-1,0,0,-1,-1,-1]) {
      data.setUint16(offset,value)
      offset += 2
    }
  }
  if (seated) {
    // Sol Heredit in his seat. He stands up six ticks before he lands and leaves four ticks later.
    for (const value of [seatedIndex,12827,1823,3123,seated===6 ? 10876 : -1,0,0,-1,-1,-1,-1,0,0,-1,-1,-1]) {
      data.setUint16(offset,value)
      offset += 2
    }
  }
  if (spells.thrall) {
    const target = spells.thrall.target
    for (const value of spells.record(target ? indices.get(target) ?? -1 : -1)) {
      data.setUint16(offset,value)
      offset += 2
    }
  }
  out.set(sol,offset)
  offset += sol.length
  // The phase byte's top bit says a tutorial block precedes these three bytes.
  out.set(tutorial,offset)
  offset += tutorial.length
  // The next bit says a client effects block follows it.
  out.set(effectsData,offset)
  offset += effectsData.length
  out.set([wave,['waiting','countdown','active','cleared','dead'].indexOf(phase) | (tutorial.length ? 128 : 0) | (effectsData.length ? 64 : 0),count],offset)
  return out
}
