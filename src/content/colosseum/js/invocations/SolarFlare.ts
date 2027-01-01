import { SolarFlareOrb } from "../entities/SolarFlareOrb";
import { SolHeredit } from "../mobs/SolHeredit";
import { Invocation } from "./Invocation";

// The north-west tile of each flare's 5x5 loop, and the corner it starts from.
// Traced: they circle the four pillars in waves 4 to 11, and the arena's middle against Sol Heredit.
const PILLAR_FLARES = [[17, 16, 2], [32, 16, 3], [17, 31, 1], [32, 31, 0]] as const;
const SOL_FLARES = [[21, 20, 2], [28, 20, 3], [21, 27, 1], [28, 27, 0]] as const;

export class SolarFlare extends Invocation {
  private orbs: SolarFlareOrb[] = [];

  override waveStarted() {
    if (this.region.getSelectedWave() !== 12) this.spawn(PILLAR_FLARES);
  }

  override tick() {
    // Sol Heredit lands before his flares arrive.
    if (this.region.getSelectedWave() === 12 && this.region.getWaveTick() === 3) this.spawn(SOL_FLARES);
    if (this.orbs.length && this.isWaveOver()) {
      this.orbs.forEach((orb) => this.region.removeEntity(orb));
      this.orbs = [];
    }
  }

  // Traced: flares left in the tick the last NPC did, but in the tick of the hit that killed Sol Heredit.
  private isWaveOver() {
    const { mobs, newMobs } = this.region;
    return mobs.some((mob) => mob instanceof SolHeredit && mob.currentStats.hitpoint <= 0)
      || (!this.region.awaitingSpawns && newMobs.length === 0 && mobs.every((mob) => mob.dying === 0));
  }

  private spawn(flares: typeof PILLAR_FLARES | typeof SOL_FLARES) {
    for (const [x, y, corner] of flares) {
      const orb = new SolarFlareOrb(this.region, { x, y }, this.tier, corner);
      // The first movement packet follows the spawn on the next tick.
      orb.moveTick = orb.waitTicks = 0;
      this.region.addEntity(orb);
      this.orbs.push(orb);
    }
  }
}
