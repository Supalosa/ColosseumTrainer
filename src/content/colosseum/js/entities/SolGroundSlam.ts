"use strict";

import { Weapon, Unit, AttackBonuses, ProjectileOptions, Random, Projectile, Entity, Region, CollisionType, LineOfSightMask, Location, CacheRenderInstancedModel, CacheRenderReferences } from "osrs-sdk";

import { COLOSSEUM_ASSETS } from "../../../../assets";

// Recorded slams dealt 4-44 before modifiers, most often in the low thirties. A
// triangular roll approximates that spread; the exact formula is unknown.
const MIN_DAMAGE = 4;
const COMMON_DAMAGE = 34;
const DAMAGE_LIMIT = 45; // exclusive

function rollDamage() {
  const roll = Random.get();
  const range = DAMAGE_LIMIT - MIN_DAMAGE;
  const rise = COMMON_DAMAGE - MIN_DAMAGE;
  return Math.floor(
    roll < rise / range
      ? MIN_DAMAGE + Math.sqrt(roll * range * rise)
      : DAMAGE_LIMIT - Math.sqrt((1 - roll) * range * (range - rise)),
  );
}

class SolGroundSlamWeapon extends Weapon {
  calculateHitDelay(distance: number) {
    return 1;
  }

  static isMeleeAttackStyle(style: string) {
    return true;
  }

  attack(from: Unit, to: Unit, bonuses: AttackBonuses = {}, options: ProjectileOptions = {}): boolean {
    const { extraDamage = 0 } = to.incomingAttackRollModifiers({ attacker: from, weapon: this, bonuses });
    this.damage = rollDamage() + extraDamage;
    to.addProjectile(new Projectile(this, this.damage, from, to, bonuses.attackStyle, options));
    return true;
  }
}

export class SolGroundSlam extends Entity {
  from: Unit;
  to: Unit;
  weapon = new SolGroundSlamWeapon();

  age = 0;

  constructor(
    region: Region,
    location: Location,
    from: Unit,
    to: Unit,
    // number from 0-1 to delay the visual effect in ticks
    readonly delay: number | null = 0
  ) {
    super(region, location);
    this.from = from;
    this.to = to;
  }

  create3dModel() {
    return CacheRenderInstancedModel.forRenderable(this, CacheRenderReferences.spotAnim([{
      id: COLOSSEUM_ASSETS.spotAnims.solDust.id,
      delay: this.delay ?? 0,
      height: 0,
    }]));
  }

  get color() {
    return "#583927";
  }

  get collisionType() {
    return CollisionType.NONE;
  }

  get lineOfSight() {
    return LineOfSightMask.NONE;
  }

  shouldDestroy() {
    return this.dying === 0;
  }

  get drawOutline() {
    return false;
  }

  visible(tickPercent) {
    // makes the sparks appear to shoot forward
    return this.age + tickPercent >= 1 + this.delay / 3;
  }

  getScale(tickPercent) {
    return this.visible(tickPercent) ? 1 - Math.min(1, (this.age - 1 + tickPercent - (this.delay / 3)) / 3): 0;
  }

  // note: is only called on the first one, should NOT consider delay as the first one is on the top left
  getAlpha(tickPercent) {
    return 0.5 - Math.min(1, (this.age - 1 + tickPercent) / 3) * 0.5;
  }

  tick() {
    --this.dying; // wait what, why isn't this in entity?
    ++this.age;
    if (this.age == 1) {
      if (this.location.x === this.to.location.x && this.location.y === this.to.location.y) {
        this.weapon.attack(this.from, this.to as Unit, {});
      }
      this.dying = 2;
    }
  }

  get size() {
    return 1;
  }
}
