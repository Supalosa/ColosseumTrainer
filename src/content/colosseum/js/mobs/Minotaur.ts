import {
  CacheRenderModel,
  CacheRenderReferences,
  MeleeWeapon,
  LineOfSight,
  Mob,
  UnitBonuses,
} from "osrs-sdk";

import { COLOSSEUM_ASSETS } from "../../../../assets";

/** Semantic pose indices mapped to the cache sequences extracted for NPC 12812. */
export enum MinotaurAnimations {
  Idle = 0,
  Walk = 1,
  Defend = 2,
  Attack = 3,
  Heal = 4,
  Spawn = 5,
  Death = 6,
}

// Captured: a heal followed by its first melee ten ticks later, while the
// player stood in reach from the ninth tick.
const HEAL_DELAY = 10;
// Centre to centre, as in Supalosa/osrs-colosseum's MINOTAUR_HEAL_RANGE.
const HEAL_RANGE = 7;

export class Minotaur extends Mob {
  static readonly NPC_ID = COLOSSEUM_ASSETS.npcs.minotaur.id;

  override get xpBonusMultiplier() {
    return 1.1;
  }

  override mobName() {
    return "Minotaur";
  }

  override get combatLevel() {
    return 318;
  }

  override setStats() {
    // Melee projectiles otherwise resolve on the firing tick. The Minotaur's
    // hitsplat is observed one tick after its attack.
    this.weapons = { crush: new MeleeWeapon({ setDelay: 2 }) };
    this.stats = {
      attack: 300,
      strength: 360,
      defence: 190,
      range: 120,
      magic: 250,
      hitpoint: 225,
    };
    this.currentStats = JSON.parse(JSON.stringify(this.stats));
  }

  override get bonuses(): UnitBonuses {
    return {
      attack: { stab: 0, slash: 0, crush: 15, magic: 0, range: 0 },
      defence: { stab: 0, slash: 0, crush: 0, magic: 0, range: 12 },
      other: { meleeStrength: 64, rangedStrength: 0, magicDamage: 1, prayer: 0 },
    };
  }

  override get healthRegeneration() {
    return { amount: 5, ticks: 20 };
  }

  override get attackSpeed() {
    return 5;
  }

  override get attackRange() {
    return 1;
  }

  override get size() {
    return 3;
  }

  override attackStyleForNewAttack() {
    return "crush";
  }

  override attackIfPossible() {
    // A melee attack takes priority and consumes this cooldown.
    super.attackIfPossible();
    if (!this.aggro || !this.canAttack() || this.attackDelay > 0) return;
    const x = this.location.x + 1, y = this.location.y - 1;
    // The entire one-tile ring around the 3x3 footprint suppresses healing,
    // even at a diagonal where the ordinary melee attack cannot connect.
    const player = this.aggro.location;
    if (Math.max(Math.abs(player.x - x), Math.abs(player.y - y)) <= 2) return;
    for (const ally of this.region.mobs) {
      if (ally === this || ally.isDying() || ally.currentStats.hitpoint <= 0 ||
          ally.currentStats.hitpoint * 4 >= ally.stats.hitpoint * 3) continue;
      const middle = Math.floor(ally.size / 2);
      const tx = ally.location.x + middle, ty = ally.location.y - middle;
      if (!LineOfSight.hasLineOfSight(this.region, x, y, tx, ty, 1, HEAL_RANGE)) continue;
      ally.heal(ally.stats.hitpoint);
      this.didAttack(MinotaurAnimations.Heal);
      // A heal holds its next action, melee or heal, for two attack cycles.
      this.attackDelay = HEAL_DELAY;
      break;
    }
  }

  override get idlePoseId() {
    return MinotaurAnimations.Idle;
  }

  override get walkingPoseId() {
    return MinotaurAnimations.Walk;
  }

  override get attackAnimationId() {
    return MinotaurAnimations.Attack;
  }

  override get deathAnimationId() {
    return MinotaurAnimations.Death;
  }

  override create3dModel() {
    return CacheRenderModel.forRenderable(this, CacheRenderReferences.npc(Minotaur.NPC_ID));
  }

  override get deathAnimationLength() {
    return 4;
  }
}
