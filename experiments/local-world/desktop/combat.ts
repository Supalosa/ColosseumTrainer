import {effects} from './effects'
import {SoundCache} from '../headless'
import {COLOSSEUM_ASSETS} from '../../../src/assets'
import type {Mob} from '../../../../osrs-sdk/src/sdk/Mob'
import type {Unit} from '../../../../osrs-sdk/src/sdk/Unit'
import type {Player} from '../../../../osrs-sdk/src/sdk/Player'

// A client index identifies one particular spawn, even if the trainer adds
// reinforcements at the front of the list or removes an NPC mid-wave.
const byIndex = new Map<number,Mob>()
const indices = new WeakMap<Unit,number>()
let nextIndex = 1
const animations = new WeakMap<Unit,number>()

const weaponSpots = new WeakMap<Unit,number>()
export function watchAnimations(unit:Unit) {
  unit.setAnimationListener({
    async animationChanged(id) { animations.set(unit,id) },
    spotAnimChanged(spots) {
      const spot = spots.find(s=>s.channel==='weapon-attack')
      if (spot) weaponSpots.set(unit,spot.id)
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

// The SDK resolves prayer protection and damage before setting lastHitAgo.
// Keep simultaneous hits separate, including zero-damage blocks.
export function hits(unit:Unit) {
  if (unit.lastHitAgo !== 0) return []
  return unit.incomingProjectiles.filter(p => p.remainingDelay === 0 && p.damage >= 0 &&
    !(p.options.cancelOnDeath && p.from?.isDying())).map(p=>p.damage)
}

// The trainer uses semantic action indices, while the client expects cache sequences.
type Definition = typeof COLOSSEUM_ASSETS.npcs
const npcDefinitions = new Map<number, Definition[keyof Definition]["animations"]>(Object.values(COLOSSEUM_ASSETS.npcs).map(def=>[def.id,def.animations] as const))
function npcAnimation(mob:Mob, id:number) {
  const pose = takeAnimation(mob)
  const anim = npcDefinitions.get(id)
  if (!anim || pose < 0) return -1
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
  // The game client owns the visual lifetime. Drain the SDK's newly
  // launched graphics once, leaving its hit resolution queues intact.
  for (const {projectile:p,startLocation} of player.region.projectileGraphics.splice(0)) {
    const v = p.options.visuals
    if (v.projectileSound) SoundCache.play(v.projectileSound)
    if (p.options.sound) SoundCache.play(p.options.sound)
    if (v.hidden || !v.spotAnim) continue
    // Keep visual launch timing separate from the SDK's damage tick.
    let start = v.startCycleOffset ?? (v.visualDelayTicks ?? 0)*30
    let end = v.endCycleOffset ?? p.totalDelay*30 - (v.hitEarlyCycleOffset ?? (v.visualHitEarlyTicks ?? 0)*30)
    switch (v.spotAnim.id) {
      case 2673: start = 58; end = 90; break
      case 2126: start = 56; break
      case 1459:
        start = 67
        // Fit the Shaman's observed 80-cycle minimum and four-cycle steps.
        end = Math.max(80,start + p.distance*4)
        break
    }
    const to = 'location' in p.to ? p.to.location : p.to
    const centre = 'location' in p.to ? (p.to.size-1)/2 : 0
    records.push(v.spotAnim.id,start,Math.max(start+1,end),
      p.from === player ? 0 : indices.get(p.from) ?? -1,
      p.to === player ? 0 : 'location' in p.to ? indices.get(p.to) ?? -1 : -1,
      1798+Math.round(startLocation.x),Math.round(3132-startLocation.y),Math.round(1798+to.x+centre),Math.round(3132-to.y+centre))
  }
  return records
}

export function withNpcs(frame:Uint8Array, player:Player, mobs:Mob[], wave:number, phase:string, ticks:number) {
  byIndex.clear()
  // Allocate slots before resolving any launch on a spawn tick.
  for (const mob of mobs) {
    let index = indices.get(mob)
    if (!index) {
      index = nextIndex++
      if (nextIndex === 32767) nextIndex = 1
      indices.set(mob,index)
      watchAnimations(mob)
    }
    byIndex.set(index,mob)
  }
  const projectiles = shots(player)
  const trailer = effects(player,weaponSpots.get(player) ?? -1)
  weaponSpots.delete(player)
  const out = new Uint8Array(frame.length + trailer.length*2 + 7 + projectiles.length*2 + 1 + 30*mobs.length + 3)
  out.set(frame)
  const data = new DataView(out.buffer)
  let offset = frame.length
  for (const value of trailer) {
    data.setUint16(offset,value)
    offset += 2
  }
  const {attack,defence,strength,range,magic} = player.currentStats
  out.set([attack,defence,strength,range,magic],offset)
  data.setUint16(offset+5,ticks)
  offset += 7
  for (const value of projectiles) {
    data.setUint16(offset,value)
    offset += 2
  }
  out[offset++] = projectiles.length/9
  for (const mob of mobs) {
    const index = indices.get(mob)!
    const id = (mob.constructor as typeof Mob & {NPC_ID:number}).NPC_ID
    if (!Number.isInteger(id)) throw Error('Missing Colosseum NPC definition')
    const damage = hits(mob)
    const orbs = ['first-orb','second-orb','third-orb'].map(channel =>
      mob.spotAnims.find(spot=>spot.channel===channel)?.id ?? -1)
    // Trainer and client both anchor large NPCs at the south-west tile.
    for (const value of [index,id,1798+mob.location.x,3132-mob.location.y,npcAnimation(mob,id),
      mob.currentStats.hitpoint,mob.stats.hitpoint,...Array.from({length:4},(_,i)=>damage[i] ?? -1),
      Number(mob.aggro === player && !mob.isDying() && !player.isDying()),...orbs]) {
      data.setUint16(offset,value)
      offset += 2
    }
  }
  out.set([wave,['waiting','countdown','active','cleared','dead'].indexOf(phase),mobs.length],offset)
  return out
}
