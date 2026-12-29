import { Invocation } from "./Invocation";

/** Percent taken off the player's maximum Hitpoints at each tier. */
const REDUCTION = [0, 10, 20, 40];

export class Frailty extends Invocation {
  // Traced: a player above the maximum is cut to it on the tick the wave starts, without a hitsplat.
  override waveStarted() {
    const { player } = this;
    player.currentStats.hitpoint = Math.min(player.currentStats.hitpoint, player.maxHitpoints);
  }

  // Traced: 99 becomes 90 at tier 1 and 60 at tier 3, so the reduction rounds down.
  override maxHitpoints(maximum: number) {
    return maximum - Math.floor((maximum * REDUCTION[this.tier]) / 100);
  }
}
