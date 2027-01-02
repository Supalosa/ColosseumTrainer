import { Player } from "osrs-sdk";
import type { IncomingAttackRoll, IncomingAttackRollModifiers, Projectile } from "osrs-sdk";

import type { Invocation } from "./invocations";
import type { WavesRegion } from "./WavesRegion";

/** The player in a wave, subject to its invocations. */
export class ColosseumPlayer extends Player {
  private get invocations(): Invocation[] {
    return (this.region as WavesRegion).invocations ?? [];
  }

  override gameMessage(text: string) {
    (this.region as WavesRegion).clientEffects.message(text);
  }

  override damageTaken(projectile: Projectile) {
    super.damageTaken(projectile);
    this.invocations.forEach((invocation) => invocation.hitTaken(this, projectile));
  }

  override incomingAttackRollModifiers(attack: IncomingAttackRoll): IncomingAttackRollModifiers {
    return this.invocations.reduce(
      (modifiers, invocation) => ({ ...modifiers, ...invocation.incomingAttackRollModifiers(attack) }),
      super.incomingAttackRollModifiers(attack),
    );
  }

  protected override weaponRange() {
    return this.invocations.reduce((range, invocation) => invocation.attackRange(this, range), super.weaponRange());
  }

  override get maxHitpoints() {
    return this.invocations.reduce((maximum, invocation) => invocation.maxHitpoints(maximum), this.stats.hitpoint);
  }
}
