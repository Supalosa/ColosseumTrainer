import type { IncomingAttackRoll, IncomingAttackRollModifiers } from "osrs-sdk";

import { Invocation } from "./Invocation";

// Old School RuneScape Wiki: at tier III enemies skip the accuracy check.
const DEFENCE_MULTIPLIER = [1, 0.67, 0.34, 0];
// Traced: hits of 1 at tier I and 3 at tier II, so an accurate roll of zero gets it too. Misses and blocked hits do not.
const EXTRA_DAMAGE = [0, 1, 3, 6];

export class Relentless extends Invocation {
  override incomingAttackRollModifiers(_attack: IncomingAttackRoll): IncomingAttackRollModifiers {
    return {
      defenceMultiplier: DEFENCE_MULTIPLIER[this.tier],
      extraDamage: EXTRA_DAMAGE[this.tier],
      ...(this.tier === 3 && { guaranteedHit: true }),
    };
  }
}
