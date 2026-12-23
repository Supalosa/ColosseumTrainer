import { decodeLosWaveUrl } from "../content/colosseum/js/LosWaveUrl";
import type { Point } from "./arena";
import type { MobKind, MobSpec } from "./engine";
import type { Goal, Problem } from "./solver";

// los.colosim.com coordinates are the trainer's translated by (-10, -9).
const OFFSET = { x: 10, y: 9 };
const KIND_BY_TYPE: Record<number, MobKind> = {
  1: "shaman",
  2: "javelin",
  3: "jaguar",
  4: "manticore",
  5: "minotaur",
  6: "shockwave",
  7: "shaman",
};
const TYPE_BY_KIND: Record<MobKind, number> = {
  shaman: 1,
  javelin: 2,
  jaguar: 3,
  manticore: 4,
  minotaur: 5,
  shockwave: 6,
};

export function parsePosition(url: string): { mobs: MobSpec[]; player: Point | null } {
  const decoded = decodeLosWaveUrl(new URL(url));
  if (!decoded) throw new Error(`Not a colosim LOS link: ${url}`);
  const mobs = decoded.mobs.map((mob): MobSpec => {
    const kind = KIND_BY_TYPE[mob.type];
    if (!kind) throw new Error(`Unknown NPC type ${mob.type}`);
    return {
      kind,
      x: mob.x + OFFSET.x,
      y: mob.y + OFFSET.y,
      delay: decoded.fromWaveStart ? 3 : 0,
      spawning: decoded.fromWaveStart,
      // "u" means the style is known but the orbs are not charged yet.
      charged: kind === "manticore" && !!mob.extra && !mob.extra.startsWith("u"),
    };
  });
  const player = decoded.player && { x: decoded.player.x + OFFSET.x, y: decoded.player.y + OFFSET.y };
  return { mobs, player };
}

/** Pair a starting link with a link showing the wanted end state. NPCs match by type, then by order. */
export function problemFromUrls(startUrl: string, goalUrl?: string): Problem {
  const start = parsePosition(startUrl);
  if (!start.player) throw new Error("The starting link has no player position");
  const goal: Goal = {};
  if (goalUrl) {
    const end = parsePosition(goalUrl);
    const pending = [...end.mobs];
    goal.mobs = start.mobs.map((mob) => {
      const index = pending.findIndex((other) => other.kind === mob.kind);
      return index < 0 ? null : { at: pending.splice(index, 1).map(({ x, y }) => ({ x, y })) };
    });
    if (pending.length) throw new Error("The goal link contains NPCs that are not in the starting link");
    if (end.player) goal.player = [end.player];
  }
  return { mobs: start.mobs, player: start.player, goal };
}

export function toLosPoint({ x, y }: Point): Point {
  return { x: x - OFFSET.x, y: y - OFFSET.y };
}

export function fromLosPoint({ x, y }: Point): Point {
  return { x: x + OFFSET.x, y: y + OFFSET.y };
}

export function positionUrl(kinds: MobKind[], mobs: Point[], player: Point): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const tokens = mobs.map((mob, i) => {
    const { x, y } = toLosPoint(mob);
    return `${pad(x)}${pad(y)}${TYPE_BY_KIND[kinds[i]]}.`;
  });
  const { x, y } = toLosPoint(player);
  return `https://los.colosim.com/?${tokens.join("")}#${x + y * 256}`;
}
