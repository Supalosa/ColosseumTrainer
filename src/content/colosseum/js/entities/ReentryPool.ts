import { Projectile, Random } from "osrs-sdk";

import { SolSandPool } from "./SolSandPool";

// Reported by a player: a pool hits on every tick spent on it. The Old School RuneScape Wiki says every
// two ticks, and gives the maximum. The minimum, and a first hit on the tick the player steps in, are assumed.
const POOL_DAMAGE = { min: 1, max: 15 };

/** Molten sand left where a falling javelin lands. */
export class ReentryPool extends SolSandPool {
  override opacity() {
    return 1 as const;
  }

  override get color() {
    return "#FFBB00" as const;
  }

  override tick() {
    ++this.age;
    const player = this.region.players[0];
    if (!player || player.dying >= 0) return;
    if (this.age >= 2 && player.location.x === this.location.x && player.location.y === this.location.y) {
      const damage = POOL_DAMAGE.min + Math.floor(Random.get() * (POOL_DAMAGE.max - POOL_DAMAGE.min + 1));
      player.addProjectile(new Projectile(null, damage, player, player, "typeless", { setDelay: 0 }));
    }
  }
}
