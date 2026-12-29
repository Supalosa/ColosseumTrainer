import type { Item, PlayerStats, TutorialCallout } from "osrs-sdk";
import type { PreconstructedWave } from "../PreconstructedWave";

/** A scripted lesson. Every attempt rebuilds the player, applies the setup and reseeds. */
export type Tutorial = {
  /** Names it in links, such as "shaman-shuffle". */
  id: string;
  /** What a client's lesson list shows. */
  title: string;
  summary: string;
  /** Who it is for: a first clear, steady clears for money, or speedruns. */
  level: "beginner" | "intermediate" | "advanced";
  /** How hard it is among the lessons of its level. */
  difficulty: 1 | 2 | 3;
  /** Fixes the rolls while the player follows the script. A different action changes later ones. */
  seed: number;
  setup: {
    /** NPCs take a `key` for callouts to name them by, and an optional `hp`. */
    wave: PreconstructedWave;
    /** Current levels. The rest keep the wave defaults. */
    levels?: Partial<PlayerStats>;
    /** Ticks left on each timed effect. */
    effects?: { divineCombat?: number; divineRanged?: number; surge?: number };
    /** Items by slot. Without it, players keep the inventory they set up. */
    inventory?: Record<number, () => Item>;
  };
  callouts: TutorialCallout[];
};
