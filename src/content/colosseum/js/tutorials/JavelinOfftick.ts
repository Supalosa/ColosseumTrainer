import { missedPrayer, npc, playerAt, prayer, prayerOff, prayerOn, tile, walkingTo } from "osrs-sdk";
import type { TutorialCallout } from "osrs-sdk";
import { icon } from "./icons";
import type { Tutorial } from "./Tutorial";

const magic = icon("protect-magic"), missiles = icon("protect-missiles"), melee = icon("protect-melee");
const order = `${missiles} ${magic} ${missiles} ${melee}`;

/** Hold the world on one tick until the right protection prayer is on. */
const flick = (id: string, at: TutorialCallout["at"], style: "Magic" | "Range" | "Melee", from: string, text: string): TutorialCallout => ({
  id,
  at,
  pause: true,
  timeout: null,
  // Prompts on consecutive ticks cannot be read while the wave runs.
  ifLive: "skip",
  text,
  highlight: [npc(from), prayer(`Protect from ${style}`)],
  doneWhen: [prayerOn(`Protect from ${style}`)],
});

/**
 * Two tiles south, the javelin's shot lands one tick ahead of a mage-first manticore. Counted from
 * the player's arrival, the javelin fires on ticks 1, 6, 11 and 16 and the orbs on 2 to 4 and 12 to 14.
 */
export const javelinOfftick: Tutorial = {
  id: "javelin-offtick",
  title: "Javelin offtick",
  summary: "Move so a javelin fires one tick before a manticore, then switch prayers for each shot.",
  level: "beginner",
  difficulty: 2,
  seed: 7,
  setup: {
    wave: {
      npcs: [
        { key: "manticore", type: "manticore", x: 21, y: 18, attackPattern: "m" },
        { key: "javelin", type: "javelin-colossus", x: 24, y: 18, attackPattern: null },
      ],
      player: { x: 17, y: 18 },
      countdown: false,
    },
  },
  callouts: [
    { at: { when: missedPrayer() }, end: "fail", text: "That attack was not prayed against." },
    {
      id: "south",
      at: { tick: 1 },
      pause: true,
      timeout: null,
      text: `Move two tiles south. The javelin then fires one tick before the manticore.<br>${order}`,
      highlight: [tile(17, 20), npc("javelin")],
      doneWhen: [walkingTo(17, 20)],
    },
    flick("shot", { after: "south", when: playerAt(17, 20) }, "Range", "javelin",
      `The javelin fires next tick. Turn on ${missiles}`),
    flick("orb1", { after: "shot" }, "Magic", "manticore", `First orb next tick. Turn on ${magic}`),
    flick("orb2", { after: "orb1" }, "Range", "manticore", `Second orb next tick. Turn on ${missiles}`),
    flick("orb3", { after: "orb2" }, "Melee", "manticore", `Last orb next tick. Turn on ${melee}`),
    {
      id: "rest",
      at: { after: "orb3" },
      pause: true,
      timeout: null,
      ifLive: "skip",
      text: "Nothing fires next tick. Turn your prayer off.",
      highlight: [prayer("Protect from Melee")],
      doneWhen: [prayerOff("Protect from Melee")],
    },
    flick("again", { after: "rest" }, "Range", "javelin",
      `The javelin fires again, five ticks after its first shot. Turn on ${missiles}`),
    {
      id: "solo",
      at: { after: "again" },
      pause: true,
      timeout: null,
      text: `Now without prompts. The javelin fires in five ticks, then the three orbs.<br>${order}`,
      highlight: [npc("javelin"), npc("manticore")],
    },
    { at: { after: "solo", delay: 8 }, end: "pass", text: "Every attack met the right prayer." },
  ],
};
