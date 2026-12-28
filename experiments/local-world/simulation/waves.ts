import { arceuus } from './arceuus'
import type { Unit } from '../../../../osrs-sdk/src/sdk/Unit'
import { SolarFlareOrb } from '../../../src/content/colosseum/js/entities/SolarFlareOrb'
import { Sound, Trainer } from '../headless'
import { Obligator } from './obligator'
import { EquipmentControls } from './sol'
import { TimedPotion } from './effects'
import { DelayedAction } from '../../../../osrs-sdk/src/sdk/DelayedAction'
import { cacheSound } from '../../../../osrs-sdk/src/sdk/audio/CacheSoundEffects'
import { Settings } from '../../../../osrs-sdk/src/sdk/Settings'
import type { Item } from '../../../../osrs-sdk/src/sdk/Item'
import type { UnitEquipment } from '../../../../osrs-sdk/src/sdk/Unit'
import { LoadoutRegistry } from '../../../../osrs-sdk/src/content/LoadoutRegistry'
import { configureColosseumPlayer, wavesLoadout } from '../../../src/content/colosseum/js/ColosseumLoadout'
import { colosseumSettings } from '../../../src/content/colosseum/js/ColosseumSettings'
import { WavesRegion, WAVE_COMPOSITIONS, type WaveNumber } from '../../../src/content/colosseum/js/WavesRegion'
import type { PreconstructedWave } from '../../../src/content/colosseum/js/PreconstructedWave'

function waveItem(id:number|null):Item|null {
  if (id === null) return null
  const template = LoadoutRegistry.get(id)
  if (!template) throw Error('Unknown Colosseum loadout item '+id)
  const ItemType = template.constructor as new () => Item
  return new ItemType()
}

class DesktopWavesRegion extends WavesRegion {
  override initialiseRegion() {
    const {player} = super.initialiseRegion()
    // The worker bypasses the canvas reset routine. Resolve fresh item
    // instances per slot so potion doses cannot leak across copies or retries.
    const equipment = Object.fromEntries(Object.entries(wavesLoadout.equipment)
      .map(([slot,id]) => [slot,waveItem(id)])) as UnitEquipment
    const inventory = Array.from({length:28},(_,i)=>waveItem(wavesLoadout.inventory[i] ?? null))
    inventory.splice(24,3,new TimedPotion('combat'),new TimedPotion('ranged'),new TimedPotion('surge'))
    inventory[27] = new Obligator()
    player.setUnitOptions({equipment,inventory})
    configureColosseumPlayer(player)
    // Revision 243 sends one SYNTH_SOUND per incoming splat, even on a
    // block. Rotate variants without consuming the simulation's RNG.
    let damageVariant = 0, blockVariant = 0
    player.hitSound = damaged => {
      const id = damaged ? 509 + damageVariant++ % 2 : 2841 + blockVariant++ % 5
      return new Sound(cacheSound(id),1,400) // 20 client cycles
    }
    player.currentStats.range = player.stats.range + Math.floor(player.stats.range*.1)+4
    return {player}
  }

  /** Start the selected wave, or a preconstructed one. Returns true when it moved the player. */
  start(wave:WaveNumber,forceDoubleSouth:boolean,npcsAggressive:boolean,preconstructed:PreconstructedWave|null=null) {
    this.setSelectedWave(wave)
    colosseumSettings.set({forceDoubleSouth,npcsAggressive},false)
    this.usePreconstructedWave(preconstructed)
    this.requestWaveStart()
    const tile = preconstructed?.player
    const player = this.players[0]
    if (!tile || !player || (player.location.x === tile.x && player.location.y === tile.y)) return false
    player.setLocation(tile)
    player.moveTo(tile.x,tile.y)
    return true
  }

  override onUnitDeath(unit:Unit) {
    super.onUnitDeath(unit)
    const player = this.players[0]
    if (player) arceuus(player).killed(player,unit)
  }

  solarFlare = 0

  override postTick() {
    // A cleared wave stays live for the player. Its clock and reinforcement
    // countdown stop, so a late reinforcement never reopens it.
    if (this.phase === 'cleared') return
    super.postTick()
    const spawnTick = this.getSelectedWave() === 12 ? 3 : 0
    if (!this.solarFlare || this.phase !== 'active' || this.getWaveTick() !== spawnTick) return
    Trainer.player = this.players[0]
    for (const [x,y,corner] of [[21,20,2],[28,20,3],[21,27,1],[28,27,0]]) {
      const orb = new SolarFlareOrb(this,{x,y},this.solarFlare,corner)
      // The first movement packet follows the spawn on the next tick.
      orb.moveTick = orb.waitTicks = 0
      this.addEntity(orb)
    }
  }

  override midTick() {
    // Native movement packets consume true tiles. No SDK renderer runs
    // client ticks to drain its separate interpolation queues.
    for (const unit of this.mobs) unit.visualPath.length = 0
  }

  override onGameOver() {
    // The worker owns its clock and the host offers a retry. The default
    // SDK implementation stops the canvas loop and adds a reset button.
  }

  get phase() {
    if (this.isWaveStartModalOpen()) return 'waiting'
    if (this.players.length === 0) return 'dead'
    // Let the SDK finish a simultaneous player and last-NPC death.
    if (this.players[0].currentStats.hitpoint === 0 || this.mobs.length || this.newMobs.length)
      return 'active'
    return this.getWaveTick() === 0 ? 'countdown' : 'cleared'
  }
}

export function createWaveRegion(wave:number,forceDoubleSouth=false,npcsAggressive=true) {
  if (!Number.isInteger(wave) || !(wave in WAVE_COMPOSITIONS)) throw Error('Invalid Colosseum wave')
  // Each worker owns one arena. Never carry delayed attacks into a retry.
  DelayedAction.reset()
  EquipmentControls.instance.resetEquipmentInteractions()
  Settings.use3dView = false
  colosseumSettings.set({waveNumber:wave,forceDoubleSouth,npcsAggressive}, false)
  return new DesktopWavesRegion([])
}
