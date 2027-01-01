import { Manticore, Projectile } from "osrs-sdk";
import type { Player } from "osrs-sdk";

import { Invocation } from "./Invocation";

/** Manticores fire two projectiles per orb. From tier II, their damaging hits apply venom. */
export class Mantimayhem extends Invocation {
  private venomDelay = 0;

  override waveStarted() {
    this.loadManticores();
  }

  private loadManticores() {
    for (const mob of [...this.region.mobs, ...this.region.newMobs])
      if (mob instanceof Manticore) mob.projectilesPerOrb = 2;
  }

  override hitTaken(player: Player, projectile: Projectile) {
    if (this.tier < 2 || !(projectile.from instanceof Manticore) || projectile.damage <= 0) return;
    // Traced: venom starts the tick after the hit.
    if (!player.poison.venomed && !this.venomDelay) this.venomDelay = 2;
  }

  override tick() {
    // One can join partway through a preconstructed wave.
    this.loadManticores();
    const player = this.player;
    if (!player || player.isDying()) return;
    if (this.venomDelay && --this.venomDelay === 0) {
      player.poison.startVenom();
      this.region.clientEffects.message("You have been poisoned by venom!");
    }
  }

  override waveEnded() {
    this.player.poison.clear();
  }
}
