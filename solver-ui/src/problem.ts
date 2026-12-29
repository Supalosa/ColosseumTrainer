import { getArena } from "../../src/solver/arena";
import type { MobKind } from "../../src/solver/engine";
import { fromLosPoint } from "../../src/solver/losUrl";
import type { Goal, Problem } from "../../src/solver/solver";
import { NPC_INFO, NPC_TYPES } from "./constants";
import type { LineOfSight } from "./lineOfSight";
import type { Coordinates, Mob } from "./types";

const KINDS: Record<number, MobKind> = {
  [NPC_TYPES.SERPENT_SHAMAN]: "shaman",
  [NPC_TYPES.JAVELIN_COLOSSUS]: "javelin",
  [NPC_TYPES.JAGUAR_WARRIOR]: "jaguar",
  [NPC_TYPES.MANTICORE]: "manticore",
  [NPC_TYPES.MINOTAUR]: "minotaur",
  [NPC_TYPES.SHOCKWAVE_COLOSSUS]: "shockwave",
  [NPC_TYPES.REINFORCEMENT_SHAMAN]: "shaman",
};

export type Settings = {
  goal: "overlap" | "tiles";
  /** Indexes of the two NPCs to stack. */
  pair: [number, number];
  overlap: number;
  /** The end position has to hold without further clicks. */
  holds: boolean;
  minimise: "ticks" | "clicks";
  /** Longest solve to consider when looking for the fewest clicks. */
  maxTicks: number;
  /** Zero tick loss with a weapon of this speed, or 0 when missed attacks are fine. */
  weaponSpeed: number;
  weaponRange: number;
  noHeal: boolean;
  /** Items cannot be picked up, so they can be clicked every tick. */
  fullInventory: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  goal: "overlap",
  pair: [0, 1],
  overlap: 3,
  holds: true,
  minimise: "ticks",
  maxTicks: 14,
  weaponSpeed: 0,
  weaponRange: 1,
  noHeal: false,
  fullInventory: false,
};

/** Seconds to search for. Clicks take longer, as every tick count has to be tried. */
export const timeLimit = ({ minimise }: Settings) => (minimise === "clicks" ? 120 : 30);

export const npcName = (mob: Mob, index: number) => {
  const kind = KINDS[mob[2]];
  return `${index + 1}. ${kind[0].toUpperCase()}${kind.slice(1)}`;
};

/** Every number of tiles two NPCs can share, with what it looks like. */
export function overlapChoices(a?: Mob, b?: Mob): { tiles: number; label: string }[] {
  if (!a || !b) return [];
  const [s, t] = [NPC_INFO[a[2]].size, NPC_INFO[b[2]].size];
  const least = Math.min(s, t);
  const shapes = new Map<number, string>();
  for (let w = 1; w <= least; w++) for (let h = w; h <= least; h++) shapes.set(w * h, `${w}×${h}`);
  return [...shapes]
    .sort(([x], [y]) => y - x)
    .map(([tiles, shape]) => ({
      tiles,
      label: `${tiles} tile${tiles > 1 ? "s" : ""} (${tiles === least * least && s === t ? "fully stacked" : shape})`,
    }));
}

/** Turn what is on the board into a problem, or throw an Error that says what to fix. */
export function buildProblem(los: LineOfSight, settings: Settings): Problem {
  const { mobs } = los;
  const start = los.stepStartPosition ?? los.selected;
  if (mobs.length === 0) throw new Error("Add some NPCs to the board first.");
  if (los.fromWaveStart) throw new Error('Solves start mid-wave for now, so turn off "From wave start".');

  const arena = getArena();
  const tile = ([x, y]: Coordinates, what: string) => {
    const point = fromLosPoint({ x, y });
    try {
      arena.tile(point);
    } catch {
      throw new Error(`${what} is not on the arena floor.`);
    }
    return point;
  };
  const npc = (mob: Mob, i: number, [x, y]: Coordinates, what: string) => {
    const { size } = NPC_INFO[mob[2]];
    for (let dx = 0; dx < size; dx++) {
      for (let dy = 0; dy < size; dy++) tile([x + dx, y - dy], `${npcName(mob, i)}${what}`);
    }
    return fromLosPoint({ x, y });
  };

  const goal: Goal = { settled: settings.holds };
  if (settings.goal === "overlap") {
    const [a, b] = settings.pair;
    if (!mobs[a] || !mobs[b] || a === b) throw new Error("Pick two different NPCs to stack.");
    goal.overlap = [{ mobs: [a, b], tiles: settings.overlap }];
  } else {
    if (los.goals.size === 0 && !los.goalPlayer) {
      throw new Error("Press “Set end tiles”, then drag the NPCs to where they should end.");
    }
    goal.mobs = mobs.map((mob, i) => {
      const at = los.goals.get(mob);
      return at ? { at: [npc(mob, i, at, "'s end tile")] } : null;
    });
    if (los.goalPlayer) goal.player = [tile(los.goalPlayer, "Your end tile")];
  }
  if (settings.noHeal) {
    // It must be able to keep attacking you after the solve, or it heals the moment that is over.
    goal.mobs = mobs.map((mob, i) => {
      const wanted = goal.mobs?.[i] ?? null;
      return mob[2] === NPC_TYPES.MINOTAUR ? { ...wanted, los: true } : wanted;
    });
  }
  if (settings.weaponSpeed) goal.keepsAttacking = true;

  return {
    mobs: mobs.map((mob, i) => ({
      kind: KINDS[mob[2]],
      ...npc(mob, i, [mob[3], mob[4]], ""),
      charged: mob[2] === NPC_TYPES.MANTICORE && !!mob[7] && !mob[7].startsWith("u"),
    })),
    player: tile(start, "The player"),
    items: los.items.map((item) => tile(item, "An item")),
    fullInventory: settings.fullInventory,
    goal,
    minimise: [settings.minimise],
    // Trading ticks for clicks is an endless search without a cap.
    ...(settings.minimise === "clicks" && { maxTicks: settings.maxTicks }),
    playerRange: settings.weaponRange,
    ...(settings.weaponSpeed && { attackEvery: settings.weaponSpeed }),
    ...(settings.noHeal && { noHeal: {} }),
    timeLimitMs: timeLimit(settings) * 1000,
    maxNodes: 12_000_000,
  };
}
