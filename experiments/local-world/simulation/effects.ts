import {arceuus} from './arceuus'
import type {Player} from '../../../../osrs-sdk/src/sdk/Player'
import {Piety} from '../../../../osrs-sdk/src/content/prayers/Piety'
import {RapidHeal} from '../../../../osrs-sdk/src/content/prayers/RapidHeal'
import {Potion} from '../../../../osrs-sdk/src/sdk/gear/Potion'
import {SanfewSerum} from '../../../../osrs-sdk/src/content/items/SanfewSerum'
import {COLOSSEUM_ASSETS} from '../../../src/assets'
import {sounds, sound} from '../headless'
import {clientEffects} from './client-effects'

// State belongs to one player, so retries discard cooldowns and pending effects.
class Timers {
  combat = 0
  ranged = 0
  surge = 0
  elapsed = 0
  quick = false
}

const states = new WeakMap<Player,Timers>()
export function timers(player:Player) {
  let state = states.get(player)
  if (!state) states.set(player,state = new Timers())
  return state
}

// The shared SDK marks Rapid Heal unavailable until a host supplies its
// regeneration timing. Reset the countdown on both edges of a prayer flick.
class DesktopRapidHeal extends RapidHeal {
  override levelRequirement() { return 22 }
  override tick() {
    const wasActive = this.isActive
    super.tick()
    if (wasActive !== this.isActive) this.player.regenTimer.hitpoint = this.isActive ? 50 : 100
    else if (this.isActive && this.player.regenTimer.hitpoint > 50) this.player.regenTimer.hitpoint = 50
  }
  constructor(private readonly player:Player) { super() }
}

// Zeal replaces Piety and shares its groups and 24-point drain rate.
class Zeal extends Piety {
  override get name() { return 'Zeal' }
  override levelRequirement() { return 84 }
}

export function configureDesktopPrayers(player:Player) {
  const book = player.prayerController.prayers
  const piety = book.findIndex(p=>p instanceof Piety)
  if (piety >= 0 && player.stats.attack >= 75 && player.stats.strength >= 75) book[piety] = new Zeal()
  const slot = book.findIndex(p=>p instanceof RapidHeal)
  if (slot >= 0) book[slot] = new DesktopRapidHeal(player)
}

const melee = ['attack','strength','defence'] as const
export class TimedPotion extends Potion {
  constructor(readonly kind:'combat'|'ranged'|'surge') { super() }
  get cacheItemId() { return {combat:23685,ranged:23733,surge:30875}[this.kind] }

  override inventoryLeftClick(player:Player) {
    if (this.kind === 'surge' ? timers(player).surge > 0 || player.currentStats.specialAttack >= 100
        : player.currentStats.hitpoint <= 10) return
    super.inventoryLeftClick(player)
  }

  override drink(player:Player) {
    super.drink(player)
    const stats = player.currentStats
    timers(player)[this.kind] = 500
    if (this.kind === 'surge') {
      stats.specialAttack = Math.min(100,stats.specialAttack+25)
      sound(6182)
    } else {
      stats.hitpoint -= 10
      if (this.kind === 'ranged') stats.range = player.stats.range + Math.floor(player.stats.range*.1)+4
      else for (const stat of melee) stats[stat] = player.stats[stat] + Math.floor(player.stats[stat]*.15)+5
      sound(510,20)
    }
  }
}

export class RangingPotion extends Potion {
  get cacheItemId() { return 2444 }

  override drink(player:Player) {
    super.drink(player)
    const boost = Math.floor(player.stats.range*.1)+4
    player.currentStats.range = Math.min(player.currentStats.range,player.stats.range)+boost
  }
}

// Run before the SDK applies queued drinks. A fresh dose reports 500 on its first tick.
export function advanceTimers(player:Player) {
  const state = timers(player)
  if (state.surge) state.surge--
  if (state.combat > 0 && --state.combat === 0) {
    for (const stat of melee) player.currentStats[stat] = Math.min(player.stats[stat],player.currentStats[stat])
  }
  if (state.ranged > 0 && --state.ranged === 0) {
    player.currentStats.range = Math.min(player.stats.range,player.currentStats.range)
  }
  if (++state.elapsed % 100 === 0) {
    for (const stat of [...melee,'range','magic'] as const) {
      const diff = player.currentStats[stat]-player.stats[stat]
      if (diff > 0 && (stat === 'range' ? state.ranged : stat !== 'magic' && state.combat)) continue
      player.currentStats[stat] -= Math.sign(diff)
    }
  }
  const potion = player.eats.currentPotion
  if (potion) sound(2401)
  if (potion instanceof SanfewSerum) serumMessages(player,potion.doses)
}

// Traced lines, in order. Curing venom leaves poison, so it gives no immunity.
function serumMessages(player:Player,doses:number) {
  if (!player.poison.venomed) clientEffects.message("You're temporarily immunised against poison.")
  clientEffects.message("You're cured from disease.")
  clientEffects.message("You've become immunised against disease.")
  clientEffects.message('You drink some of your Sanfew Serum.')
  clientEffects.message(doses ? `You have ${doses} dose${doses===1 ? '' : 's'} of potion left.` : 'You have finished your potion.')
}

// Variable sound records (ID and client-cycle delay), then a fixed 24-byte trailer.
export function effects(player:Player,spot:number) {
  const state = timers(player)
  // The SDK dispatches the shriek two ticks later. Schedule both synths
  // on the original pool tick so they share the client's animation clock.
  const words:number[] = []
  for (let i=0; i<sounds.length && words.length<100; i+=2) {
    const id = sounds[i]
    if (id === COLOSSEUM_ASSETS.sounds.solPoolSpawn.id) {
      words.push(id,30)
      if (words.length<100) words.push(10046,90)
    } else if (id !== COLOSSEUM_ASSETS.sounds.solPoolShriek.id) words.push(id,sounds[i+1])
  }
  sounds.length = 0
  // Upgraded prayers have a separate client varp from the base prayer book.
  const zeal = Boolean(player.prayerController.isPrayerActiveByName('Zeal'))
  const spells = arceuus(player)
  return [...words,spells.duration,spells.cooldown,spells.charges,spells.deathCooldown,spells.result,
    words.length/2,state.combat,state.ranged,Math.ceil(state.surge/10),
    player.currentStats.specialAttack,Number(player.useSpecialAttack) | Number(state.quick)<<1 | Number(zeal)<<2,spells.spot>=0 ? spells.spot : spot]
}
