import { npc, npcAt, playerAt, tile, walkingTo } from "osrs-sdk";
import type { Tutorial } from "./Tutorial";

/** Bring a shaman out from behind a manticore with one step south and one back north. */
export const shamanShuffle: Tutorial = {
  id: "shaman-shuffle",
  title: "Shaman shuffle",
  summary: "Bring a shaman out from behind a manticore by stepping south and back north.",
  level: "beginner",
  difficulty: 1,
  seed: 7,
  setup: {
    wave: {
      npcs: [
        { key: "manticore", type: "manticore", x: 21, y: 18, attackPattern: "m" },
        { key: "shaman", type: "serpent-shaman", x: 24, y: 18, attackPattern: null },
      ],
      player: { x: 17, y: 18 },
      countdown: false,
    },
  },
  callouts: [
    {
      id: "south",
      at: { tick: 1 },
      pause: true,
      timeout: null,
      text: "The shaman is stuck behind the manticore. Step one tile south to draw it out.",
      highlight: [tile(17, 19), npc("shaman")],
      doneWhen: [walkingTo(17, 19)],
    },
    {
      // The player starts on this tile, so it only counts after the step south.
      id: "north",
      at: { after: "south", when: playerAt(17, 19) },
      pause: true,
      timeout: null,
      text: "Now step back north. The pillar still hides you, so the shaman keeps walking.",
      highlight: [tile(17, 18), npc("shaman")],
      doneWhen: [walkingTo(17, 18)],
    },
    {
      at: { after: "north", when: npcAt("shaman", 21, 19) },
      end: "pass",
      text: "The shaman is now directly south of the manticore.",
      highlight: [npc("shaman")],
    },
  ],
};
