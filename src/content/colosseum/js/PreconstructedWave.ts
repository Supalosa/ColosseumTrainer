/**
 * A wave whose NPCs, player tile and start timing are set in advance rather
 * than rolled from the wave's composition. LOS links are one source; another
 * source, such as a tutorial, can build one directly. Coordinates are
 * WavesRegion tiles.
 */
export type PreconstructedWave = {
  npcs: PreconstructedNpc[];
  /** Where the player stands when the wave starts, or null to stay put. */
  player: { x: number; y: number } | null;
  /** Spawn after the five-tick wave-start countdown, with the Fremennik warband, instead of instantly. */
  countdown: boolean;
  /** False leaves the Fremennik warband out of a countdown wave. */
  fremenniks?: boolean;
  /** The NPCs leave the player alone. */
  passive?: boolean;
  /** Who joins after the usual delay. Without it, a countdown wave gets those of the wave it opens, and others none. */
  reinforcements?: PreconstructedReinforcements;
  /** What every manticore without an order of its own throws first, (r)ange or (m)age. Otherwise they pick. */
  manticoreFirst?: "r" | "m";
  /** NPCs with a spawnTick come in where a wave's reinforcements would, picked anew each time, not on their own tiles. */
  randomReinforcements?: boolean;
  /**
   * The tile of a countdown wave's Fremennik archer. With it nothing about the layout is
   * rolled: the warband forms around it and reinforcements take the free gate columns from west to east.
   */
  warband?: { x: number; y: number };
};

export const PRECONSTRUCTED_REINFORCEMENTS = ["none", "jaguar", "shaman-jaguar", "minotaur", "minotaur-shaman"] as const;
export type PreconstructedReinforcements = (typeof PRECONSTRUCTED_REINFORCEMENTS)[number];

export const PRECONSTRUCTED_NPC_TYPES = [
  "serpent-shaman",
  "javelin-colossus",
  "jaguar-warrior",
  "manticore",
  "minotaur",
  "shockwave-colossus",
] as const;

export type PreconstructedNpc = {
  type: (typeof PRECONSTRUCTED_NPC_TYPES)[number];
  x: number;
  y: number;
  /**
   * A manticore's orb order, as Manticore.setAttackPattern takes it, such as "r" or "uMrm".
   * "u" or null spawns it uncharged with its order undecided.
   */
  attackPattern: string | null;
  /** Hitpoints it spawns with, out of its usual maximum. */
  hp?: number;
  /** A name for WavesRegion.preconstructedMob to find it by. */
  key?: string;
  /** Joins this many ticks after the wave's first NPCs, instead of with them. The wave lasts until it has. */
  spawnTick?: number;
};

const MAX_NPCS = 32;
const MAX_SPAWN_TICK = 1000;
const tile = (value: unknown) => Number.isInteger(value) && (value as number) >= 0 && (value as number) < 64;
const point = (value: unknown): value is { x: number; y: number } =>
  typeof value === "object" && value !== null && tile((value as { x: unknown }).x) && tile((value as { y: unknown }).y);

/** Check a wave that arrived as untrusted data, such as a worker message. */
export function readPreconstructedWave(value: unknown): PreconstructedWave | null {
  if (typeof value !== "object" || value === null) return null;
  const { npcs, player, countdown, reinforcements, manticoreFirst, randomReinforcements = false, fremenniks = true, warband } = value as Record<string, unknown>;
  if (!Array.isArray(npcs) || npcs.length === 0 || npcs.length > MAX_NPCS) return null;
  const start = point(player) ? { x: player.x, y: player.y } : null;
  if (player !== null && !start) return null;
  if (typeof countdown !== "boolean") return null;
  if (reinforcements !== undefined && !PRECONSTRUCTED_REINFORCEMENTS.includes(reinforcements as PreconstructedReinforcements))
    return null;
  if (manticoreFirst !== undefined && manticoreFirst !== "r" && manticoreFirst !== "m") return null;
  if (typeof randomReinforcements !== "boolean" || typeof fremenniks !== "boolean") return null;
  if (warband !== undefined && !point(warband)) return null;
  const result: PreconstructedNpc[] = [];
  for (const npc of npcs) {
    if (!point(npc)) return null;
    const { type, attackPattern, spawnTick = 0 } = npc as Record<string, unknown>;
    if (!PRECONSTRUCTED_NPC_TYPES.includes(type as PreconstructedNpc["type"])) return null;
    if (attackPattern !== null && (typeof attackPattern !== "string" || !/^(u|u?(r|m|[rmM]{3}))$/.test(attackPattern)))
      return null;
    if (!Number.isInteger(spawnTick) || (spawnTick as number) < 0 || (spawnTick as number) > MAX_SPAWN_TICK) return null;
    const read: PreconstructedNpc = { type: type as PreconstructedNpc["type"], x: npc.x, y: npc.y, attackPattern: attackPattern as string | null };
    if (spawnTick) read.spawnTick = spawnTick as number;
    result.push(read);
  }
  // Someone has to open the wave. It would otherwise be over at once.
  if (result.every((npc) => npc.spawnTick) && !(countdown && fremenniks)) return null;
  const wave: PreconstructedWave = { npcs: result, player: start, countdown };
  if (reinforcements !== undefined) wave.reinforcements = reinforcements as PreconstructedReinforcements;
  if (manticoreFirst) wave.manticoreFirst = manticoreFirst;
  if (randomReinforcements) wave.randomReinforcements = true;
  if (!fremenniks) wave.fremenniks = false;
  if (warband !== undefined) wave.warband = { x: warband.x, y: warband.y };
  return wave;
}
