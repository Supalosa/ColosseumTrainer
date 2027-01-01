import { Random } from "osrs-sdk";
import type { Location } from "osrs-sdk";

import {
  FremennikWarbandAnimations,
  FremennikWarbandArcher,
  FremennikWarbandBerserker,
  FremennikWarbander,
  FremennikWarbandSeer,
} from "../mobs/FremennikWarband";
import { SolHeredit } from "../mobs/SolHeredit";
import { Invocation } from "./Invocation";

const TYPES = [
  { type: FremennikWarbandArcher, cooldown: 5 },
  { type: FremennikWarbandSeer, cooldown: 4 },
  { type: FremennikWarbandBerserker, cooldown: 3 },
] as const;
// Logged: Sol Heredit's wave has no warband, and its one Fremennik comes three ticks after he lands.
const SOL_SPAWN_TICK = 3;

/** A fourth Fremennik of a random type joins the warband. */
export class Quartet extends Invocation {
  /**
   * Logged: it spawns one tile south-east of the archer, which completes the diamond, and stands south
   * of the player, or north where south is blocked. 12 of 12 waves.
   */
  createMember(archer: Location) {
    const { type, cooldown } = TYPES[Math.floor(Random.get() * TYPES.length)];
    return new type(this.region, { x: archer.x + 1, y: archer.y + 1 }, {
      cooldown, spawnDelay: 2, spawnTick: this.region.getWaveTick(), positionPriority: ["south", "north"],
    });
  }

  override tick() {
    if (this.region.getSelectedWave() !== 12) return;
    if (this.region.getWaveTick() === SOL_SPAWN_TICK) {
      const member = this.createMember(this.region.randomArcherSpawn());
      member.setAggro(this.player);
      this.region.addMob(member);
      member.playAnimation(FremennikWarbandAnimations.Spawn);
    }
    // Assumed: it leaves when Sol Heredit dies, so it never holds the wave open. Every logged one died first.
    const { mobs } = this.region;
    if (!mobs.some((mob) => mob instanceof SolHeredit && mob.currentStats.hitpoint <= 0)) return;
    mobs.filter((mob) => mob instanceof FremennikWarbander).forEach((mob) => {
      this.region.clearAggroFor(mob);
      this.region.removeMob(mob);
    });
  }
}
