import { AttackStyle, AttackStyleTypes } from '../../../../osrs-sdk/src/sdk/AttackStylesController'
import type { AttackBonuses } from '../../../../osrs-sdk/src/sdk/gear/Weapon'
import type { Player } from '../../../../osrs-sdk/src/sdk/Player'
import type { Unit } from '../../../../osrs-sdk/src/sdk/Unit'
import { MeleeWeapon } from '../../../../osrs-sdk/src/sdk/weapons/MeleeWeapon'
import { sound } from '../headless'
import { thrustDamage, thrustMultiplier, thrustRolls } from './thrust'

export class Obligator extends MeleeWeapon {
  // Revision 243 PLAYER_INFO_V2 sequences in appearance order, including turn.
  static readonly poses = [15126,15127,15127,15128,15127,15127,15129]
  static readonly thrust = 15131

  override get cacheItemId() { return 34715 }
  override get equipSoundId() { return 2247 }
  override get weight() { return 4.989 }
  override get isTwoHander() { return true }
  override get attackSpeed() { return 5 }
  override get attackRange() { return 1 }
  override get attackAnimationId() { return Obligator.thrust }
  override attackStyleCategory() { return AttackStyleTypes.BLUNT }
  override defaultStyle() { return AttackStyle.AGGRESSIVECRUSH }
  override attackStyles() { return [this.defaultStyle()] }

  override inventoryLeftClick(player:Player) {
    // The clicked slot holds the old weapon. The offhand needs another slot.
    if (player.equipment.weapon && player.equipment.offhand && !player.openInventorySlots().length) return
    super.inventoryLeftClick(player)
  }

  override setStats() {
    this.bonuses = {
      attack: {stab:22,slash:-8,crush:120,magic:0,range:0},
      defence: {stab:0,slash:16,crush:0,magic:3,range:8},
      other: {meleeStrength:40,rangedStrength:0,magicDamage:0,prayer:3},
      targetSpecific: {undead:0,slayer:0}
    }
  }

  override _calculateHitDamage(from:Unit, to:Unit, bonuses:AttackBonuses) {
    return thrustDamage(to.bonuses.defence, () => super._calculateHitDamage(from,to,bonuses))
  }

  protected override damageRolls(to:Unit) { return thrustRolls(to.bonuses.defence) }

  override attack(from:Unit, target:Unit, bonuses:AttackBonuses = {}) {
    const {x,y} = from.location
    const [tx,ty] = target.getClosestTileTo(x,y)
    const dx = tx-x, dy = ty-y
    if (Math.abs(dx)+Math.abs(dy) !== 1) return false

    // Roll the selected target first. Every overlapping NPC gets its own
    // accuracy, damage, protection and XP calculation for the same swing.
    const strike = (mob:Unit) => {
      const multiplier = thrustMultiplier(x,y,dx,dy,mob)
      return multiplier > 0 && super.attack(from,mob,{
        ...bonuses,attackStyle:'crush',overallMultiplier:(bonuses.overallMultiplier ?? 1)*multiplier
      })
    }
    if (!strike(target)) return false
    for (const mob of from.region.mobs) {
      if (mob !== target && !mob.isDying() && mob.canBeAttacked() && mob.visible()) strike(mob)
    }

    // One spot and one set of client-cycle sound delays per thrust.
    from.addSpotAnim({channel:'weapon-attack',id:4425,animation:Obligator.thrust})
    sound(12655,30)
    sound(12654,26)
    sound(12657,11)
    return true
  }
}
