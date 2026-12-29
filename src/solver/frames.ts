import { Simulation } from "./engine";
import { toLosPoint } from "./losUrl";
import type { Problem, Solution } from "./solver";

export type Frame = ReturnType<typeof frames>[number];

/** Everything needed to draw a solve, in link coordinates. The first frame is the starting position. */
export function frames(problem: Problem, solution: Solution) {
  const { arena } = new Simulation(problem.mobs, problem.player).engine;
  const items = solution.items.map(toLosPoint);
  const simulation = new Simulation(
    problem.mobs,
    problem.player,
    problem.playerRange,
    solution.items,
    problem.attackEvery,
    problem.fullInventory,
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
  const start = { ...capture(), action: null, via: null, wandered: false, shift: false, redX: false };
  return [
    start,
    ...solution.steps.map(({ action, wander, shift }) => {
      const { hit } = simulation.step(action, wander);
      const shown =
        action?.type === "walk"
          ? { ...action, to: toLosPoint(action.to) }
          : action?.type === "take"
            ? { ...action, to: items[action.item] }
            : action;
      const via = simulation.passedThrough < 0 ? null : toLosPoint(arena.point(simulation.passedThrough));
      return { ...capture(hit), action: shown, via, wandered: !!wander, shift: !!shift, redX: simulation.redXActive };
    }),
  ];
}
