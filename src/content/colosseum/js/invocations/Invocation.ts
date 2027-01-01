import type { IncomingAttackRoll, IncomingAttackRollModifiers, Mob, Player, Projectile } from "osrs-sdk";

import type { WavesRegion } from "../WavesRegion";

/** One modifier at the tier chosen for a wave. A new instance is made for each wave. */
export abstract class Invocation {
  constructor(protected readonly region: WavesRegion, readonly tier: number) {}

  protected get player(): Player {
    return this.region.players[0];
  }

  /** The tick the wave's NPCs spawn. */
  waveStarted() {}

  /** The end of each later tick of the wave. region.getWaveTick() counts from 1. */
  tick() {}

  /** The first tick after the last NPC died. */
  waveEnded() {}

  /** The player set this enemy back to an earlier point of the fight. */
  enemyReset(_enemy: Mob) {}

  /** A hit landed on the player. projectile.damage is capped at their Hitpoints, rolledDamage is not. */
  hitTaken(_player: Player, _projectile: Projectile) {}

  /** Changes to an attack roll made against the player. */
  incomingAttackRollModifiers(_attack: IncomingAttackRoll): IncomingAttackRollModifiers {
    return {};
  }

  /** The player's attack range, given the range so far. */
  attackRange(_player: Player, range: number): number {
    return range;
  }

  /** The most Hitpoints the player can have, given the maximum so far. */
  maxHitpoints(maximum: number): number {
    return maximum;
  }
}
