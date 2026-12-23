import { readFileSync } from "fs";
import { join } from "path";

import { getArena, GRID } from "./arena";
import { Simulation } from "./engine";
import { toLosPoint } from "./losUrl";
import type { Problem, Solution } from "./solver";

/** Everything the viewer draws, in link coordinates. The first frame is the starting position. */
function frames(problem: Problem, solution: Solution) {
  const { arena } = new Simulation(problem.mobs, problem.player).engine;
  const items = solution.items.map(toLosPoint);
  const simulation = new Simulation(
    problem.mobs,
    problem.player,
    problem.playerRange,
    solution.items,
    problem.attackEvery,
  );
  const capture = (hit = -1) => {
    const { player, mobs } = simulation.snapshot();
    return {
      hit,
      player: toLosPoint(player),
      mobs: mobs.map((mob) => ({ ...toLosPoint(mob), los: mob.los, delay: mob.delay })),
      cleared: simulation.clearedTiles().map(toLosPoint),
      items: simulation.itemsLeft().map(toLosPoint),
    };
  };
  const start = { ...capture(), action: null, via: null };
  return [
    start,
    ...solution.steps.map(({ action, wander }) => {
      const { hit } = simulation.step(action, wander);
      const shown =
        action?.type === "walk"
          ? { ...action, to: toLosPoint(action.to) }
          : action?.type === "take"
            ? { ...action, to: items[action.item] }
            : action;
      const via = simulation.passedThrough < 0 ? null : toLosPoint(arena.point(simulation.passedThrough));
      return { ...capture(hit), action: shown, via, wandered: !!wander };
    }),
  ];
}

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
    frames: frames(problem, solution),
  }));
  const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
  // The build only emits JavaScript, so the template is read from the sources.
  return readFileSync(join(__dirname, "../../src/solver/viewer.html"), "utf8")
    .replace("/*SOLVES*/[]", () => json(data))
    .replace("/*WALLS*/[]", () => json(walls));
}
