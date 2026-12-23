import { readFileSync } from "fs";
import { join } from "path";

import { getArena, GRID } from "./arena";
import { frames } from "./frames";
import { toLosPoint } from "./losUrl";
import type { Problem, Solution } from "./solver";

/** A self-contained page that animates one or more solves. */
export function renderViewer(solves: { name: string; problem: Problem; solution: Solution }[]): string {
  const { blocked } = getArena();
  const walls: number[][] = [];
  blocked.forEach((wall, g) => {
    const { x, y } = toLosPoint({ x: g % GRID, y: Math.floor(g / GRID) });
    if (wall) walls.push([x, y]);
  });
  const data = solves.map(({ name, problem, solution }) => ({
    name,
    kinds: problem.mobs.map((mob) => mob.kind),
    timers: !!problem.noHeal,
    every: problem.attackEvery ?? 0,
    npcClickCost: problem.npcClickCost ?? 2,
    frames: frames(problem, solution),
  }));
  const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
  // The build only emits JavaScript, so the template is read from the sources.
  return readFileSync(join(__dirname, "../../src/solver/viewer.html"), "utf8")
    .replace("/*SOLVES*/[]", () => json(data))
    .replace("/*WALLS*/[]", () => json(walls));
}
