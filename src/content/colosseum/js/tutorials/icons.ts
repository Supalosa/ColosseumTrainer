import { COLOSSEUM_ASSETS } from "../../../../assets";

const { npcs } = COLOSSEUM_ASSETS;
/** What a client draws for each icon: a cache sprite, or an NPC's model. */
const ICONS = {
  "protect-magic": "sprite:127",
  "protect-missiles": "sprite:128",
  "protect-melee": "sprite:129",
  manticore: `npc:${npcs.manticore.id}`,
  javelin: `npc:${npcs.javelinColossus.id}`,
  shaman: `npc:${npcs.serpentShaman.id}`,
  shockwave: `npc:${npcs.shockwaveColossus.id}`,
  jaguar: `npc:${npcs.jaguarWarrior.id}`,
  minotaur: `npc:${npcs.minotaur.id}`,
};

/** An icon inside a callout's text, as in `Turn on ${icon("protect-magic")}.` */
export function icon(name: keyof typeof ICONS) {
  if (!ICONS[name]) throw new Error(`Unknown tutorial icon: ${name}`);
  return `<icon=${ICONS[name]}>`;
}
