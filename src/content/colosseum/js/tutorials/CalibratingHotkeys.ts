import { tabOpened } from "osrs-sdk";
import type { TutorialCallout, TutorialTab } from "osrs-sdk";
import { icon } from "./icons";
import type { Tutorial } from "./Tutorial";

/** Each tab with its name and some of what it holds. */
const TABS: [TutorialTab, string, string][] = [
  ["prayer", "Prayer", icon("protect-magic") + icon("protect-missiles") + icon("protect-melee")],
  ["inventory", "Inventory", icon("scythe") + icon("twisted-bow") + icon("shadow")],
  ["equipment", "Worn Equipment", icon("head-slot")],
  ["magic", "Spellbook", icon("resurrect-ghost") + icon("resurrect-skeleton") + icon("resurrect-zombie")],
  ["combat", "Combat Options", icon("special-bar")],
];

/** Ask for each combat tab's hotkey in turn, among NPCs that leave the player alone. */
export const calibratingHotkeys: Tutorial = {
  id: "calibrating-hotkeys",
  title: "Calibrating hotkeys",
  summary: "Press your hotkey for each combat tab to save it.",
  level: "beginner",
  difficulty: 1,
  seed: 7,
  setup: {
    wave: {
      npcs: [
        { type: "manticore", x: 20, y: 23, attackPattern: null },
        { type: "serpent-shaman", x: 24, y: 20, attackPattern: null },
        { type: "javelin-colossus", x: 27, y: 22, attackPattern: null },
        { type: "jaguar-warrior", x: 21, y: 27, attackPattern: null },
      ],
      player: { x: 25, y: 25 },
      countdown: false,
      passive: true,
    },
  },
  callouts: [
    ...TABS.map(([tab, name, contents], i): TutorialCallout => ({
      id: tab,
      at: i ? { after: TABS[i - 1][0] } : { tick: 0 },
      asksKey: tab,
      timeout: null,
      text: `Press your ${icon(`${tab}-tab` as Parameters<typeof icon>[0])} ${name} key<br>${contents}`,
      doneWhen: [tabOpened(tab)],
    })),
    {
      at: { after: TABS[TABS.length - 1][0] },
      end: "pass",
      text: "Your hotkeys are ready.<br>You can change them at any time in the settings.",
    },
  ],
};
