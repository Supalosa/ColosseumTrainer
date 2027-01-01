import { Pathing } from "osrs-sdk";
import type { Mob } from "osrs-sdk";

import { HealingTotem } from "../mobs/HealingTotem";
import { Invocation } from "./Invocation";

// Logged: all 33 totems arrived on the tick a hit took Sol Heredit to 750 of 1500 Hitpoints or less, one of
// them at exactly 750, before he called his phase.
// That every other enemy also brings one totem at half health is assumed.
const SPAWN_HEALTH = 0.5;
// Old School RuneScape Wiki: a destroyed totem returns after two minutes.
const RETURN_TICKS = 200;
// Traced: the graphic on the totem's tile as it arrived. No sound came with it.
const SMOKE = 86;

/** The tiles around an NPC. Logged: all 33 of Sol's totems took the south-west corner, which comes first. */
function tilesAround({ location: { x, y }, size }: Mob) {
  const tiles: { x: number; y: number }[] = [];
  for (let i = 0; i <= size; i++) {
    tiles.push({ x: x - 1, y: y + 1 - i }, { x: x - 1 + i, y: y - size },
      { x: x + size, y: y - size + i }, { x: x + size - i, y: y + 1 });
  }
  return tiles;
}

/** An enemy that falls to half health is joined by a totem that heals it. */
export class Totemic extends Invocation {
  /** The wave tick from which an enemy can get a totem, or Infinity while it has one. */
  private readonly nextTotem = new Map<Mob, number>();

  /** Its totem goes, and the next one comes at half health without the wait. */
  override enemyReset(enemy: Mob) {
    this.nextTotem.delete(enemy);
    for (const mob of [...this.region.mobs, ...this.region.newMobs]) {
      if (!(mob instanceof HealingTotem) || mob.enemy !== enemy) continue;
      mob.currentStats.hitpoint = 0; // cancels a heal in flight
      this.region.clearAggroFor(mob);
      this.region.removeMob(mob);
    }
  }

  override tick() {
    const now = this.region.getWaveTick();
    for (const mob of [...this.region.mobs, ...this.region.newMobs]) {
      if (mob instanceof HealingTotem) {
        // Assumed: a totem leaves with its enemy, so it never holds the wave open.
        if (mob.enemy.dying >= 0) {
          this.region.clearAggroFor(mob);
          this.region.removeMob(mob);
        } else if (mob.currentStats.hitpoint <= 0 && this.nextTotem.get(mob.enemy) === Infinity) {
          this.nextTotem.set(mob.enemy, now + RETURN_TICKS);
        }
      } else if (mob.dying < 0 && mob.currentStats.hitpoint > 0 && now >= (this.nextTotem.get(mob) ?? 0)
        && mob.currentStats.hitpoint <= mob.stats.hitpoint * SPAWN_HEALTH) {
        const tile = tilesAround(mob).find(({ x, y }) => Pathing.canTileBePathedTo(this.region, x, y, 1, true));
        if (!tile) continue;
        this.nextTotem.set(mob, Infinity);
        this.region.addMob(new HealingTotem(this.region, tile, mob));
        this.region.clientEffects.tileGraphic(SMOKE, tile, 0, 0);
      }
    }
  }
}
