import {
  CacheRenderModel,
  CacheRenderReferences,
  DelayedAction,
  Projectile,
  Random,
  Mob,
  RangedWeapon,
  UnitBonuses,
  Weapon,
} from "osrs-sdk";
import type { Model } from "osrs-sdk";

import { COLOSSEUM_ASSETS } from "../../../../assets";
import type { WavesRegion } from "../WavesRegion";
import { Reentry } from "../invocations/Reentry";

/** Semantic pose indices mapped to the cache sequences extracted for NPC 12817. */
export enum JavelinColossusAnimations {
  Idle = 0,
  Walk = 1,
  RangeAttack = 2,
  ArtilleryAttack = 3,
  Death = 4,
}

class JavelinWeapon extends RangedWeapon {
  override calculateHitDelay(distance: number) {
    // observed this always takes 3 ticks to land. add one because it gets decremented immediately
    return 3 + 1;
  }
}

/** The Fortis Colosseum's Javelin Colossus (NPC definition 12817). */
export class JavelinColossus extends Mob {
  static readonly NPC_ID = COLOSSEUM_ASSETS.npcs.javelinColossus.id;

  override mobName() {
    return "Javelin Colossus";
  }

  override get combatLevel() {
    return 278;
  }

  override setStats() {
    this.weapons = {
      range: new JavelinWeapon({
        visuals: {
          spotAnim: {
            id: COLOSSEUM_ASSETS.spotAnims.javelinColossusProjectile.id
          },
          startCycleOffset: 58,
          endCycleOffset: 90,
        }
      }),
    };
    this.stats = {
      attack: 200,
      strength: 300,
      defence: 190,
      range: 360,
      magic: 225,
      hitpoint: 220,
    };
    this.currentStats = JSON.parse(JSON.stringify(this.stats));
  }

  override get bonuses(): UnitBonuses {
    return {
      attack: { stab: 0, slash: 0, crush: 0, magic: 0, range: 25 },
      defence: { stab: 15, slash: 15, crush: 15, magic: 20, range: 30 },
      other: { meleeStrength: 0, rangedStrength: 20, magicDamage: 1, prayer: 0 },
    };
  }

  override get healthRegeneration() {
    return { amount: 1, ticks: 100 };
  }

  override get attackSpeed() {
    return 5;
  }

  override get attackRange() {
    return 15;
  }

  override get maxHit() {
    return 48;
  }

  override get size() {
    return 3;
  }

  override attackStyleForNewAttack() {
    return "range";
  }

  override get idlePoseId() {
    return JavelinColossusAnimations.Idle;
  }

  override get walkingPoseId() {
    return JavelinColossusAnimations.Walk;
  }

  private attacks = 0;

  override attack() {
    const target = this.aggro;
    if (!target || target.isDying()) return false;
    if (++this.attacks % 5 !== 0) return super.attack();

    // Traced: lock the tile two ticks after the launch, before the player moves,
    // and show the warning one tick later. A death animation by the lock tick
    // cancels the attack. One on the warning tick still cancels the explosion,
    // because the thrower is removed before it.
    const gfx = COLOSSEUM_ASSETS.spotAnims;
    const reentry = (this.region as WavesRegion).invocations
      ?.find((invocation): invocation is Reentry => invocation instanceof Reentry);
    let tile: { x: number; y: number; z: number } | undefined;
    const graphic = (id: number, delay: number) => {
      this.region.addProjectile(new Projectile(null, 0, this, tile, "typeless", {
        visuals: { spotAnim: { id }, startCycleOffset: delay, endCycleOffset: delay + 1 },
      }));
    };
    DelayedAction.registerDelayedNpcAction(new DelayedAction(() => {
      // The death animation starts one tick after the countdown does.
      if (this.dying !== -1 && this.dying < this.deathAnimationLength) return;
      tile = { ...target.location, z: 0 };
    }, 2));
    DelayedAction.registerDelayedNpcAction(new DelayedAction(() => {
      if (!tile) return;
      graphic(gfx.javelinArtilleryTarget.id, 30);
      graphic(reentry ? Reentry.WARNING_GRAPHIC : gfx.javelinColossusArtillerySpear.id, 30);
    }, 3));
    DelayedAction.registerDelayedNpcAction(new DelayedAction(() => {
      if (!tile || !this.region.mobs.includes(this)) return;
      graphic(gfx.javelinColossusArtilleryExplosion.id, 0);
      reentry?.javelinLanded(tile);
      if (target.location.x === tile.x && target.location.y === tile.y && !target.isDying()) {
        const damage = Weapon.averagedDamage ? target.wholeDamage(24) : 3 + Math.floor(Random.get() * 43);
        target.addProjectile(new Projectile(null, damage, this, target,
          "typeless", { visuals: { hidden: true } }));
      }
    }, 6));
    return true;
  }

  override get attackAnimationId() {
    return this.attacks && this.attacks % 5 === 0
      ? JavelinColossusAnimations.ArtilleryAttack : JavelinColossusAnimations.RangeAttack;
  }

  override get deathAnimationId() {
    return JavelinColossusAnimations.Death;
  }

  override create3dModel(): Model {
    return CacheRenderModel.forRenderable(this, CacheRenderReferences.npc(JavelinColossus.NPC_ID));
  }

  override get deathAnimationLength() {
    return 3;
  }
}
