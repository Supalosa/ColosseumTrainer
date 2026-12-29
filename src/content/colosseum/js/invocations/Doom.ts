import { cacheSound, Sound, SoundCache } from "osrs-sdk";
import type { Player, Projectile } from "osrs-sdk";

import { Invocation } from "./Invocation";

const DOOM_VARBIT = 9801;
const DOOM_HITSPLAT = 73;
const DOOM_GRAPHIC = 2712;
const HIT_SOUND = 8025;
const HAZARD_SOUND = 1460;
const DEADLY_STACKS = [0, 15, 10, 5];

// A new instance is made for each wave, but stacks stay until the next wave starts.
// They belong to one player, so a retry after death starts without any.
const stacks = new WeakMap<Player, number>();

export class Doom extends Invocation {
  private counted = new Set<Projectile>();

  override waveStarted() {
    // Traced: stacks reset when the NPCs spawn, not when the last wave ends.
    if (stacks.get(this.player)) this.region.clientEffects.message("@mes_hl_gre@Your Doom points have reset to 0.</col>");
    stacks.set(this.player, 0);
    this.region.clientEffects.varbit(DOOM_VARBIT, 0);
  }

  override hitTaken(player: Player, projectile: Projectile) {
    const { weapon, from, damage, attackStyle } = projectile;
    // Traced: zero hits and venom add nothing.
    if (damage <= 0 || attackStyle === "venom" || this.counted.delete(projectile)) return;
    // The player already died to an earlier hit this tick.
    if (player.currentStats.hitpoint + damage <= 0) return;
    if (weapon) this.addStack(player, HIT_SOUND);
    else {
      this.addStack(player, HAZARD_SOUND);
      // Traced: the falling javelin, the only hazard from an NPC, adds two.
      if (from !== player) this.addStack(player, HAZARD_SOUND);
    }
  }

  override tick() {
    // Traced: a Solar Flare adds its stack on contact, one tick before its damage.
    const { player } = this;
    if (!player || player.dying >= 0) return;
    for (const projectile of player.incomingProjectiles) {
      if (projectile.age > 0 || projectile.weapon || projectile.from !== player || projectile.attackStyle !== "typeless") continue;
      this.counted.add(projectile);
      this.addStack(player, HAZARD_SOUND);
    }
    // The player's own death check has already run this tick.
    if (player.currentStats.hitpoint <= 0) player.detectDeath();
  }

  private addStack(player: Player, sound: number) {
    const cap = DEADLY_STACKS[this.tier];
    const count = (stacks.get(player) ?? 0) + 1;
    if (count > cap) return;
    stacks.set(player, count);
    const { clientEffects } = this.region;
    clientEffects.varbit(DOOM_VARBIT, count);
    clientEffects.message(`You now have @mes_hl_red@${count}/${cap} points</col> of @mes_hl_red@doom!</col>`);
    clientEffects.hitsplat(DOOM_HITSPLAT, count);
    clientEffects.playerGraphic(DOOM_GRAPHIC, 0, 60, 1);
    SoundCache.play(new Sound(cacheSound(sound), 0.1));
    // Assumed from "Certain death at 15 stacks": the player dies on the tick of the last stack.
    if (count === cap) player.currentStats.hitpoint = 0;
  }
}
