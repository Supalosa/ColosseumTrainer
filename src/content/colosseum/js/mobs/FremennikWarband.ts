import {
  CacheRenderModel,
  CacheRenderReferences,
  Collision,
  IncomingAttackRoll,
  IncomingAttackRollModifiers,
  Location,
  MagicWeapon,
  MeleeWeapon,
  Mob,
  Pathing,
  RangedWeapon,
  UnitBonuses,
} from "osrs-sdk";
import type { Region, UnitOptions } from "osrs-sdk";

import { COLOSSEUM_ASSETS } from "../../../../assets";
import { WavesRegion } from "../WavesRegion";

export enum FremennikWarbandAnimations {
  Idle = 0,
  Walk = 1,
  Attack = 2,
  Defend = 3,
  Death = 4,
  Spawn = 5,
}

const FREM_ATTACK_SPEED = 6;

class FixedMaxMeleeWeapon extends MeleeWeapon {
  constructor(private readonly fixedMaxHit: number) {
    super();
  }

  override _maxHit() {
    return this.fixedMaxHit;
  }
}

class FixedMaxRangedWeapon extends RangedWeapon {
  constructor(private readonly fixedMaxHit: number) {
    super({ setDelay: 2, visuals: {
      spotAnim: { id: COLOSSEUM_ASSETS.spotAnims.fremennikArcherProjectile.id },
      startCycleOffset: 10, endCycleOffset: 30,
    } });
  }

  override _maxHit() {
    return this.fixedMaxHit;
  }
}

class FixedMaxMagicWeapon extends MagicWeapon {
  constructor(private readonly fixedMaxHit: number) {
    super({ setDelay: 2, visuals: {
      spotAnim: { id: COLOSSEUM_ASSETS.spotAnims.fremennikSeerProjectile.id },
      startCycleOffset: 10, endCycleOffset: 30,
    } });
  }

  override _maxHit() {
    return this.fixedMaxHit;
  }
}

export type FremennikPosition = "west" | "east" | "south" | "north";

export type FremennikWarbandOptions = UnitOptions & {
  /** Formation belongs to the spawned member, independently of its combat type. */
  positionPriority: readonly [FremennikPosition, ...FremennikPosition[]];
};

/** Shared two-tile smart pathing and fixed-cycle combat for the warband. */
export abstract class FremennikWarbander extends Mob {
  private movedThisTick = false;
  private readonly positionPriority: readonly FremennikPosition[];

  constructor(region: Region, location: Location, options: FremennikWarbandOptions) {
    super(region, location, options);
    this.positionPriority = [...options.positionPriority];
  }

  private targetPosition(position: FremennikPosition): Location {
    const target = this.aggro;
    switch (position) {
      case "west": return { x: target.location.x - 1, y: target.location.y };
      case "east": return { x: target.location.x + target.size, y: target.location.y };
      case "south": return { x: target.location.x, y: target.location.y - target.size };
      case "north": return { x: target.location.x, y: target.location.y + 1 };
    }
  }

  override clientTick(tickPercent: number, tickTimestamp = window.performance.now()) {
    const target = this.aggro;
    try {
      super.clientTick(tickPercent, tickTimestamp);
    } finally {
      // Only detach facing during the client frame; pursuit and combat retain their target.
      this.aggro = target;
    }
  }

  protected override advanceVisualPath(
    baseMovementSpeed: number,
    movementSpeed = baseMovementSpeed,
    tickTimestamp = window.performance.now(),
  ) {
    const origin = { ...this.perceivedLocation };
    const step = super.advanceVisualPath(baseMovementSpeed, movementSpeed, tickTimestamp);
    if (origin.x !== this.perceivedLocation.x || origin.y !== this.perceivedLocation.y) {
      this.lastRotation = -Pathing.angle(origin.x, origin.y, this.perceivedLocation.x, this.perceivedLocation.y);
      this.aggro = null;
    }
    return step;
  }

  override get size() {
    return 1;
  }

  override get canRun() {
    return true;
  }

  /** Warbanders may stack with and move through other NPCs. */
  override get consumesSpace() {
    return false;
  }

  override get attackSpeed() {
    return FREM_ATTACK_SPEED;
  }

  override movementStep() {
    const previous = { ...this.location };
    super.movementStep();
    this.movedThisTick = previous.x !== this.location.x || previous.y !== this.location.y;
  }

  get facingTarget() {
    return this.movedThisTick ? null : this.aggro;
  }

  override canAttack() {
    const coloRegion = this.region as WavesRegion;
    // The wave clock counts completed ticks. NPCs attack before postTick
    // increments it, so the first turn after the spawn packet is tick 1.
    const tick = coloRegion.getWaveTick() + 1;
    return !this.movedThisTick && super.canAttack() && tick % this.attackSpeed === this.fremAttackTickOffset;
  }

  override canMove() {
    if (!this.aggro || this.isFrozen() || this.isStunned() || this.isDying()) return false;
    const preferred = this.targetPosition(this.positionPriority[0]);
    return this.location.x !== preferred.x || this.location.y !== preferred.y;
  }

  override getNextMovementStep() {
    if (!this.aggro) return { dx: this.location.x, dy: this.location.y };

    const seekingTiles: Location[] = [];
    for (let offset = 0; offset < this.aggro.size; offset++) {
      for (const side of [-1, this.aggro.size]) {
        const horizontal = { x: this.aggro.location.x + offset, y: this.aggro.location.y - side };
        const vertical = { x: this.aggro.location.x + side, y: this.aggro.location.y - offset };
        if (!Collision.collidesWithAnyEntities(this.region, horizontal.x, horizontal.y, 1)) {
          seekingTiles.push(horizontal);
        }
        if (!Collision.collidesWithAnyEntities(this.region, vertical.x, vertical.y, 1)) {
          seekingTiles.push(vertical);
        }
      }
    }

    const origin = { ...this.location };
    let pathResult: ReturnType<typeof Pathing.constructPaths> | null = null;
    for (const position of this.positionPriority) {
      const destination = this.targetPosition(position);
      const candidate = Pathing.constructPaths(this.region, origin, [destination]);
      if (candidate.destination?.x === destination.x && candidate.destination.y === destination.y) {
        pathResult = candidate;
        break;
      }
    }
    // Preserve the nearest reachable adjacent tile as the final fallback.
    pathResult ??= Pathing.constructPaths(this.region, origin, seekingTiles);
    const { path } = pathResult;
    if (path.length === 0) return { dx: origin.x, dy: origin.y };

    const step = path.length <= 2 ? path[0] : path[path.length - 3];
    return { dx: step.x, dy: step.y };
  }

  override get idlePoseId() {
    return FremennikWarbandAnimations.Idle;
  }

  override get walkingPoseId() {
    return FremennikWarbandAnimations.Walk;
  }

  override get attackAnimationId() {
    return FremennikWarbandAnimations.Attack;
  }

  override get deathAnimationId() {
    return FremennikWarbandAnimations.Death;
  }

  get fremAttackTickOffset(): number {
    return 0;
  }
}

export class FremennikWarbandArcher extends FremennikWarbander {
  static readonly NPC_ID = COLOSSEUM_ASSETS.npcs.fremennikWarbandArcher.id;

  override get xpBonusMultiplier() {
    return 1.125;
  }

  override mobName() {
    return "Fremennik warband archer";
  }

  override get combatLevel() {
    return 104;
  }

  override setStats() {
    this.weapons = { range: new FixedMaxRangedWeapon(14) };
    this.stats = { attack: 110, strength: 110, defence: 80, range: 110, magic: 110, hitpoint: 50 };
    this.currentStats = { ...this.stats };
  }

  override get bonuses(): UnitBonuses {
    return {
      attack: { stab: 0, slash: 0, crush: 0, magic: 0, range: 150 },
      defence: { stab: 0, slash: 0, crush: 0, magic: 75, range: 0 },
      other: { meleeStrength: 0, rangedStrength: 10, magicDamage: 1, prayer: 0 },
    };
  }

  override get attackRange() {
    return this.isFrozen() ? 2 : 1;
  }

  override attackStyleForNewAttack() {
    return "range";
  }

  override incomingAttackRollModifiers(attack: IncomingAttackRoll): IncomingAttackRollModifiers {
    const modifiers = super.incomingAttackRollModifiers(attack);
    return attack.weapon instanceof MeleeWeapon
      ? { ...modifiers, guaranteedHit: true, maxDamage: true }
      : modifiers;
  }

  override create3dModel() {
    return CacheRenderModel.forRenderable(this, CacheRenderReferences.npc(FremennikWarbandArcher.NPC_ID));
  }

  override get fremAttackTickOffset(): number {
    return 5;
  }
}

export class FremennikWarbandSeer extends FremennikWarbander {
  static readonly NPC_ID = COLOSSEUM_ASSETS.npcs.fremennikWarbandSeer.id;

  override get xpBonusMultiplier() {
    return 1.125;
  }

  override mobName() {
    return "Fremennik warband seer";
  }

  override get combatLevel() {
    return 104;
  }

  override setStats() {
    this.weapons = { magic: new FixedMaxMagicWeapon(12) };
    this.stats = { attack: 110, strength: 110, defence: 80, range: 110, magic: 110, hitpoint: 50 };
    this.currentStats = { ...this.stats };
  }

  override get bonuses(): UnitBonuses {
    return {
      attack: { stab: 0, slash: 0, crush: 0, magic: 150, range: 0 },
      defence: { stab: 50, slash: 50, crush: 50, magic: 30, range: 0 },
      other: { meleeStrength: 0, rangedStrength: 0, magicDamage: 1, prayer: 0 },
    };
  }

  override get attackRange() {
    return this.isFrozen() ? 2 : 1;
  }

  override attackStyleForNewAttack() {
    return "magic";
  }

  override incomingAttackRollModifiers(attack: IncomingAttackRoll): IncomingAttackRollModifiers {
    const modifiers = super.incomingAttackRollModifiers(attack);
    return attack.weapon instanceof RangedWeapon
      ? { ...modifiers, guaranteedHit: true, maxDamage: true }
      : modifiers;
  }

  override create3dModel() {
    return CacheRenderModel.forRenderable(this, CacheRenderReferences.npc(FremennikWarbandSeer.NPC_ID));
  }

  override get fremAttackTickOffset(): number {
    return 4;
  }
}

export class FremennikWarbandBerserker extends FremennikWarbander {
  static readonly NPC_ID = COLOSSEUM_ASSETS.npcs.fremennikWarbandBerserker.id;

  override get xpBonusMultiplier() {
    return 1.1;
  }

  override mobName() {
    return "Fremennik warband berserker";
  }

  override get combatLevel() {
    return 103;
  }

  override setStats() {
    this.weapons = { stab: new FixedMaxMeleeWeapon(29) };
    this.stats = { attack: 110, strength: 110, defence: 80, range: 110, magic: 110, hitpoint: 48 };
    this.currentStats = { ...this.stats };
  }

  override get bonuses(): UnitBonuses {
    return {
      attack: { stab: 0, slash: 0, crush: 0, magic: 0, range: 0 },
      defence: { stab: 50, slash: 50, crush: 50, magic: 0, range: 0 },
      other: { meleeStrength: 90, rangedStrength: 0, magicDamage: 1, prayer: 0 },
    };
  }

  override get attackRange() {
    return 1;
  }

  override attackStyleForNewAttack() {
    return "stab";
  }

  override incomingAttackRollModifiers(attack: IncomingAttackRoll): IncomingAttackRollModifiers {
    const modifiers = super.incomingAttackRollModifiers(attack);
    return attack.weapon instanceof MagicWeapon
      ? { ...modifiers, guaranteedHit: true, maxDamage: true }
      : modifiers;
  }

  override create3dModel() {
    return CacheRenderModel.forRenderable(this, CacheRenderReferences.npc(FremennikWarbandBerserker.NPC_ID));
  }

  override get fremAttackTickOffset(): number {
    return 3;
  }
}
