import { CacheRenderModel, CacheRenderReferences, DelayedAction, Mob, Projectile } from "osrs-sdk";
import type { IncomingAttackRoll, IncomingAttackRollModifiers, Region } from "osrs-sdk";

import { SolHeredit } from "./SolHeredit";

// Old School RuneScape Wiki: about five ticks before the first heal, then 30% of the enemy's
// Hitpoints each time. For Sol Heredit it gives 75 every 4.2 seconds. That others share his
// interval, and the flight time, are assumed.
const FIRST_HEAL_TICKS = 6;
const HEAL_INTERVAL = 7;
const HEAL_FLIGHT_TICKS = 2;
const HEAL_FRACTION = 0.3;
const SOL_HEAL = 75;
// Named for the totem in the cache.
const PROJECTILE = 2687;

export enum HealingTotemAnimations {
  Idle = 0,
  Walk = 1,
  Attack = 2,
}

/** Stands beside one enemy and heals it until the player destroys the totem. */
export class HealingTotem extends Mob {
  static readonly NPC_ID = 12825;

  constructor(region: Region, location: { x: number; y: number }, readonly enemy: Mob) {
    super(region, location, { aggro: enemy, cooldown: FIRST_HEAL_TICKS });
  }

  override mobName() {
    return "Healing totem";
  }

  override get combatLevel() {
    return 0;
  }

  override setStats() {
    // The cache gives it one Hitpoint, and a hit of 1 destroyed the recorded one.
    this.stats = { attack: 1, strength: 1, defence: 1, range: 1, magic: 1, hitpoint: 1 };
    this.currentStats = { ...this.stats };
  }

  /** Every hit on it lands for the most damage, whatever the combat style. */
  override incomingAttackRollModifiers(attack: IncomingAttackRoll): IncomingAttackRollModifiers {
    return { ...super.incomingAttackRollModifiers(attack), guaranteedHit: true, maxDamage: true };
  }

  override get attackSpeed() {
    return HEAL_INTERVAL;
  }

  override canMove() {
    return false;
  }

  override shouldChangeAggro() {
    return false;
  }

  override attackIfPossible() {
    const { enemy } = this;
    if (!this.canAttack() || this.attackDelay > 0 || enemy.dying >= 0
      || enemy.currentStats.hitpoint >= enemy.stats.hitpoint) return;
    this.didAttack();
    // Only the graphic. As an incoming projectile the heal would count as a hit on the enemy.
    this.region.addProjectileGraphic(new Projectile(null, 0, this, enemy, "heal", {
      setDelay: HEAL_FLIGHT_TICKS,
      visuals: { spotAnim: { id: PROJECTILE }, startCycleOffset: 30, endCycleOffset: 30 * HEAL_FLIGHT_TICKS },
    }).graphic);
    DelayedAction.registerDelayedAction(new DelayedAction(() => {
      // Destroying the totem cancels a heal still in flight.
      if (this.currentStats.hitpoint <= 0 || enemy.dying >= 0 || enemy.currentStats.hitpoint <= 0) return;
      const heal = enemy instanceof SolHeredit ? SOL_HEAL : Math.floor(enemy.stats.hitpoint * HEAL_FRACTION);
      enemy.currentStats.hitpoint = Math.min(enemy.stats.hitpoint, enemy.currentStats.hitpoint + heal);
    }, HEAL_FLIGHT_TICKS));
  }

  override get attackAnimationId() {
    return HealingTotemAnimations.Attack;
  }

  override create3dModel() {
    return CacheRenderModel.forRenderable(this, CacheRenderReferences.npc(HealingTotem.NPC_ID));
  }
}
