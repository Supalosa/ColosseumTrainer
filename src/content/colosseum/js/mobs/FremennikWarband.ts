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
    // The hitsplat is observed one tick after the attack.
    super({ setDelay: 2 });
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
  /** The wave tick it spawns on, from which its attack cycle counts. */
  spawnTick?: number;
};

/** Shared two-tile smart pathing and fixed-cycle combat for the warband. */
export abstract class FremennikWarbander extends Mob {
  private movedThisTick = false;
  private readonly positionPriority: readonly FremennikPosition[];
  private readonly spawnTick: number;
  /** The target's tile when this member last acted without retreating. */
  private lastTargetLocation: Location | null = null;
  /** The priority index of the position this member is retreating from this tick, or -1. */
  private retreatIndex = -1;

  constructor(region: Region, location: Location, options: FremennikWarbandOptions) {
    super(region, location, options);
    this.positionPriority = [...options.positionPriority];
    this.spawnTick = options.spawnTick ?? 0;
  }

  private targetPosition(position: FremennikPosition, { x, y }: Location = this.aggro.location): Location {
    const { size } = this.aggro;
    switch (position) {
      case "west": return { x: x - 1, y };
      case "east": return { x: x + size, y };
      case "south": return { x, y: y + 1 };
      case "north": return { x, y: y - size };
    }
  }

  private isInPreferredPosition() {
    const preferred = this.targetPosition(this.positionPriority[0]);
    return this.location.x === preferred.x && this.location.y === preferred.y;
  }

  private pathTo(destination: Location): Location[] | null {
    const result = Pathing.constructPaths(this.region, { ...this.location }, [destination]);
    return result.destination?.x === destination.x && result.destination.y === destination.y ? result.path : null;
  }

  /**
   * A target that moves so that this member already stands on its best available
   * position makes it retreat, relative to the tile the target left.
   */
  private findRetreatIndex() {
    const last = this.lastTargetLocation;
    const target = this.aggro?.location;
    if (!last || !target || (last.x === target.x && last.y === target.y)) return -1;
    const index = this.positionPriority.findIndex((position) => this.pathTo(this.targetPosition(position)));
    if (index === -1) return -1;
    const best = this.targetPosition(this.positionPriority[index]);
    return this.location.x === best.x && this.location.y === best.y ? index : -1;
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
    this.retreatIndex = this.findRetreatIndex();
    super.movementStep();
    this.movedThisTick = previous.x !== this.location.x || previous.y !== this.location.y;
    // A retreat keeps the old tile, so a target that steps back does not cause another.
    if (this.aggro && !(this.retreatIndex >= 0 && this.movedThisTick)) this.lastTargetLocation = { ...this.aggro.location };
    this.retreatIndex = -1;
  }

  get facingTarget() {
    return this.movedThisTick ? null : this.aggro;
  }

  override canAttack() {
    const coloRegion = this.region as WavesRegion;
    // The wave clock counts completed ticks. NPCs attack before postTick
    // increments it, so the first turn after the spawn packet is tick 1.
    const tick = coloRegion.getWaveTick() + 1 - this.spawnTick;
    return !this.movedThisTick && super.canAttack() && tick % this.attackSpeed === this.fremAttackTickOffset;
  }

  override canMove() {
    if (!this.aggro || this.isFrozen() || this.isStunned() || this.isDying()) return false;
    return !this.isInPreferredPosition() || this.retreatIndex >= 0;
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
    let path: Location[] | null = null;
    for (let index = 0; index < this.positionPriority.length && !path; index++) {
      const targetLocation = index <= this.retreatIndex ? this.lastTargetLocation : this.aggro.location;
      path = this.pathTo(this.targetPosition(this.positionPriority[index], targetLocation));
    }
    // Preserve the nearest reachable adjacent tile as the final fallback.
    path ??= Pathing.constructPaths(this.region, origin, seekingTiles).path;
    if (path.length === 0) return { dx: origin.x, dy: origin.y };

    const step = path.length <= 2 ? path[0] : path[path.length - 3];
    return { dx: step.x, dy: step.y };
  }

  // The path already avoids obstacles. Checking its two-tile result again as one
  // diagonal step would cut the move short at corners.
  override getXMovementTiles(): Location[] {
    return [];
  }

  override getYMovementTiles(): Location[] {
    return [];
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
