import { COLOSSEUM_ASSETS } from "../../../../assets";

const { npcs } = COLOSSEUM_ASSETS;
/** What a client draws for each icon: a cache sprite, an NPC's model, an item, an empty equipment slot or a full special attack bar. */
const ICONS = {
  "protect-magic": "sprite:127",
  "protect-missiles": "sprite:128",
  "protect-melee": "sprite:129",
  "resurrect-ghost": "sprite:2980",
  "resurrect-skeleton": "sprite:2982",
  "resurrect-zombie": "sprite:2984",
  "combat-tab": "sprite:168",
  "inventory-tab": "sprite:900",
  "equipment-tab": "sprite:901",
  "prayer-tab": "sprite:902",
  "magic-tab": "sprite:903",
  scythe: "item:22325",
  "twisted-bow": "item:20997",
  shadow: "item:27275",
  "head-slot": "slot:156",
  "special-bar": "special:100",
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
