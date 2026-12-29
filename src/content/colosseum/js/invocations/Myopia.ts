import type { Player } from "osrs-sdk";

import { Invocation } from "./Invocation";

// The longest melee reach, a halberd's. Every ranged weapon and spell reaches further before the cut.
const MELEE_REACH = 2;

/** "Your range is reduced by 2 (4, 6) tiles with autocast and ranged attacks." */
export class Myopia extends Invocation {
  override attackRange(player: Player, range: number) {
    // Assumed from that text: melee and manually cast spells keep their range.
    if (player.manualSpellCastSelection || range <= MELEE_REACH) return range;
    // Traced: at tier III a Shadow on Longrange attacked from 4 tiles, not 5, so it counts and its style bonus is
    // added first. A Venator bow, cut from 6 to 0, attacked from 1 tile, not 2.
    return Math.max(1, range - 2 * this.tier);
  }
}
