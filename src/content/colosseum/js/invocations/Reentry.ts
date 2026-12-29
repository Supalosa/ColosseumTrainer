import type { Location } from "osrs-sdk";

import { ReentryPool } from "../entities/ReentryPool";
import { Invocation } from "./Invocation";

const MOLTEN_SAND = 50743;
const MOLTEN_SAND_SOUND = 7973;

export class Reentry extends Invocation {
  /** The warning graphic of a falling javelin, in place of 2674. */
  static readonly WARNING_GRAPHIC = 2677;

  private pools: ReentryPool[] = [];

  javelinLanded(tile: Location) {
    // Cosmetic variation must not advance the combat RNG.
    const rotation = (tile.x * 17 + tile.y * 7 + this.region.getWaveTick()) % 4;
    this.region.clientEffects.location(MOLTEN_SAND, tile, rotation);
    this.region.clientEffects.areaSound(MOLTEN_SAND_SOUND, tile, 15, 1);
    if (this.pools.some(({ location }) => location.x === tile.x && location.y === tile.y)) return;
    const pool = new ReentryPool(this.region, { x: tile.x, y: tile.y });
    this.pools.push(pool);
    this.region.addEntity(pool);
  }

  // Traced: three pools lasted 21, 46 and 138 ticks. All went one tick after the wave
  // was completed, and a later landing removed none of them.
  override waveEnded() {
    for (const pool of this.pools) {
      this.region.removeEntity(pool);
      this.region.clientEffects.location(0, pool.location, 0);
    }
    this.pools = [];
  }
}
