import type { Player, Projectile } from "osrs-sdk";

import { SolHeredit } from "../mobs/SolHeredit";
import { Invocation } from "./Invocation";

export class Blasphemy extends Invocation {
  override hitTaken(player: Player, { from, rolledDamage, attackStyle }: Projectile) {
    // Traced: poison and venom do not drain. Every other hit does, including hazards. Recorded falling
    // javelins and Solar Flares did not, but all three landed under Protect from Missiles.
    if (attackStyle === "venom") return;
    // Assumed from "off-prayer": Sol's slams and grapple get past Protect from Melee, but do not drain under it.
    if (from instanceof SolHeredit && player.prayerController.isPrayerActiveByName("Protect from Melee")) return;
    // Traced: each hit is rounded down on its own, before the tier. At 0 points the prayers
    // go off two ticks later, which is when the controller's next tick takes effect.
    const drain = this.tier * Math.floor(rolledDamage / 5);
    player.currentStats.prayer = Math.max(0, player.currentStats.prayer - drain);
  }
}
