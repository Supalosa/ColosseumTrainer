import { getArena } from "../arena";
import type { Point } from "../arena";
import { Engine, MOB_STATS, mobTile, MULTIPLE, NOT_COVERED, Simulation } from "../engine";
import type { Action, MobKind, MobSpec } from "../engine";
import { fromLosPoint, positionUrl, problemFromUrls } from "../losUrl";
import { healTicks, losesNoTicks, replay, solve } from "../solver";
import type { Criterion, Problem } from "../solver";
import { mulberry32 } from "./random";
import { TrainerHarness } from "./trainerHarness";

// Sweep more of the space with e.g. SOLVER_SEEDS=1000-2000. Ranges can run in parallel.
const [FIRST_SEED, LAST_SEED] = (process.env.SOLVER_SEEDS ?? "1-150").split("-").map(Number);

const MINOTAUR_START = "https://los.colosim.com/?11112.07075.#2823";
const MINOTAUR_STACKED = "https://los.colosim.com/?11112.12125.#3339";
const TWO_JAVELINS = "https://los.colosim.com/?13112.11112.#3085";

test("position links round-trip", () => {
  const { mobs, player } = problemFromUrls(MINOTAUR_START);
  const kinds = mobs.map((mob) => mob.kind);
  expect(positionUrl(kinds, mobs, player)).toBe(MINOTAUR_START);
});

test("stacks a minotaur into a javelin with red-x, and the trainer agrees", () => {
  const problem = problemFromUrls(MINOTAUR_START, MINOTAUR_STACKED);
  const { status, solution } = solve(problem);
  expect(status).toBe("optimal");
  expect(solution).toMatchObject({ ticks: 11, clicks: 7 });
  expect(solution.steps.some((step) => step.action?.type === "attack")).toBe(true);

  const trainer = new TrainerHarness(problem.mobs, problem.player, false);
  for (const { action, shift: _, ...expected } of solution.steps) expect(trainer.step(action)).toEqual(expected);
});

test("stacks two javelins using ground items", () => {
  const problem = { ...problemFromUrls(TWO_JAVELINS), direct: true, maxTicks: 14 };
  problem.goal = { stacked: [[0, 1]] };
  expect(solve(problem).solution).toBeNull();

  const items = [
    { x: 16, y: 12 },
    { x: 14, y: 8 },
  ].map(fromLosPoint);
  const placed = solve({ ...problem, items });
  expect(placed.status).toBe("direct");
  expect(placed.solution).toMatchObject({ ticks: 14, clicks: 5 });
  const last = placed.solution.steps[13];
  expect(last.mobs[0]).toMatchObject({ x: last.mobs[1].x, y: last.mobs[1].y });

  // One item is enough, since the first red-x is remembered across a walk click.
  expect(solve({ ...problem, freeItems: 1 }).solution).toMatchObject({ ticks: 14, clicks: 5 });
});

test("only the last red-x'd NPC is held while running to an item", () => {
  const mobs: MobSpec[] = [
    { kind: "javelin", x: 23, y: 25 },
    { kind: "javelin", x: 28, y: 25 },
  ];
  const problem = { mobs, player: { x: 23, y: 26 }, goal: {}, items: [{ x: 24, y: 24 }] };
  const wait: Action = null;
  const take: Action = { type: "take", item: 0 };
  const wanders = /move randomly/;
  // One click holds the first javelin until the item under it is picked up, and no longer.
  const pickUp: Action[] = [{ type: "attack", mob: 0 }, take, wait];
  const held = { player: { x: 24, y: 24 }, mobs: [{ x: 23, y: 25 }, {}] };
  expect(replay(problem, pickUp).steps[2]).toMatchObject(held);
  expect(() => replay(problem, [...pickUp, wait])).toThrow(wanders);
  expect(() => replay(problem, [...pickUp, take])).toThrow("No such item");
  // With a full inventory the item stays, and holds for as long as it is clicked.
  const full = { ...problem, fullInventory: true };
  expect(replay(full, [...pickUp, take, take, take]).steps[5]).toMatchObject(held);
  expect(() => replay(full, [...pickUp, wait])).toThrow(wanders);
  expect(() => replay(full, [...pickUp, take, take, wait])).toThrow(wanders);
  // A walk click makes the red-x inactive; clicking an item brings it back.
  const walkUnder: Action = { type: "walk", to: { x: 23, y: 24 } };
  expect(replay(problem, [{ type: "attack", mob: 0 }, walkUnder, take]).steps[2].mobs[0]).toMatchObject({
    x: 23,
    y: 25,
  });
  expect(() => replay(problem, [walkUnder, take])).toThrow(wanders);
  expect(() => replay(problem, [take, wait])).toThrow(wanders);
  expect(() => replay(problem, [{ type: "attack", mob: 1 }, take, take])).toThrow();
  expect(() => replay(problem, [{ type: "attack", mob: 0 }, { type: "walk", to: { x: 24, y: 24 } }, wait])).toThrow(
    wanders,
  );
});

test("never does worse than random play that reached the same position", () => {
  const arena = getArena();
  const kinds = Object.keys(MOB_STATS) as MobKind[];
  let compared = 0;
  let red = 0;
  for (let seed = FIRST_SEED; seed <= LAST_SEED; seed++) {
    const next = mulberry32(seed);
    const player = arena.point(next(arena.count));
    const near = Array.from({ length: arena.count }, (_, id) => arena.point(id)).filter(
      ({ x, y }) => Math.max(Math.abs(x - player.x), Math.abs(y - player.y)) <= 4,
    );
    const mobs: MobSpec[] = [];
    while (mobs.length < 2) {
      const spec: MobSpec = { kind: kinds[next(kinds.length)], ...near[next(near.length)] };
      try {
        new Simulation([spec], player);
        mobs.push(spec);
      } catch {
        // Does not fit; draw again.
      }
    }
    const items = seed % 2 ? [near[next(near.length)], near[next(near.length)]] : [];
    const fullInventory = seed % 4 === 1;
    const simulation = new Simulation(mobs, player, 1, items, 5, fullInventory);
    const actions: Action[] = [];
    const length = 3 + next(4);
    try {
      while (actions.length < length) {
        const roll = next(6);
        const under = simulation.engine.coveredBy(simulation.mobs, 0, simulation.player);
        let action: Action = null;
        // Mostly dive under NPCs and red-x them, since that is the subtle part.
        if (under >= 0 && roll < 4) action = { type: "attack", mob: under };
        else if (roll === 0) action = { type: "attack", mob: next(2) };
        else if (roll < 3) action = { type: "walk", to: arena.point(simulation.mobs[next(2)] & 0x3ff) };
        else if (items.length) action = { type: "take", item: next(2) };
        else if (roll < 5) action = { type: "walk", to: near[next(near.length)] };
        simulation.step(action);
        actions.push(action);
      }
    } catch {
      // The position before the illegal action is still a valid target.
    }
    if (actions.length === 0) continue;
    const problem: Problem = { mobs, player, items, fullInventory, goal: {}, maxTicks: actions.length };
    const played = replay(problem, actions);
    const end = played.steps[played.steps.length - 1];
    problem.goal = { player: [end.player], mobs: end.mobs.map(({ x, y }) => ({ at: [{ x, y }] })) };
    if (healTicks(problem, played).length === 0) problem.noHeal = {};
    for (const criterion of ["ticks", "clicks"] as Criterion[]) {
      const { status, solution } = solve({ ...problem, minimise: [criterion] });
      expect({ seed, status }).toEqual({ seed, status: "optimal" });
      expect({ seed, ok: solution[criterion] <= played[criterion] }).toEqual({ seed, ok: true });
      if (problem.noHeal) expect({ seed, heals: healTicks(problem, solution) }).toEqual({ seed, heals: [] });
      if (solution.steps.some((step) => step.action && step.action.type !== "walk")) red++;
    }
    compared++;
  }
  expect(compared).toBeGreaterThan(80);
  expect(red).toBeGreaterThan(20);
});

/**
 * Fewest clicks for each reachable end position, by trying every click on every tick.
 * Ends that hold without more input are listed again with "settled" after them.
 */
function bruteForce(
  { mobs, player, items: points = [], fullInventory }: Problem,
  ticks: number,
  npcClickCost: number,
): Map<string, number> {
  const engine = new Engine(mobs.map((mob) => mob.kind));
  const { arena, n } = engine;
  const tiles = Array.from({ length: arena.count }, (_, id) => id);
  const items = points.map((point) => arena.tile(point));
  // The click being followed: a tile from the list, an NPC, or an item.
  type Intent = { to?: number; mob?: number; item?: number };
  const intents: Intent[] = [
    ...tiles.map((to) => ({ to })),
    ...mobs.map((_, mob) => ({ mob })),
    ...items.map((to, item) => ({ to, item })),
  ];
  type State = { mobs: Int32Array; tile: number; attacked: number; left: number; costs: number[] };
  const start = arena.tile(player);
  const root: State = {
    mobs: engine.encode(mobs),
    tile: start,
    attacked: -1,
    left: (1 << items.length) - 1,
    costs: intents.map((_, k) => (k === start ? 0 : Infinity)),
  };
  let layer = new Map([["", root]]);
  const ends = new Map([[[start, ...Array.from(root.mobs, mobTile)].join(), 0]]);
  for (let t = 0; t < ticks; t++) {
    const next = new Map<string, State>();
    layer.forEach((state) => {
      const least = Math.min(...state.costs);
      const cover = engine.coveredBy(state.mobs, 0, state.tile);
      const after = new Int32Array(n);
      engine.stepMobs(state.mobs, 0, state.tile, after);
      intents.forEach((intent, k) => {
        const { to: target, mob = -1, item = -1 } = intent;
        if (item >= 0 && !(state.left & (1 << item))) return;
        const attacked = mob >= 0 ? mob : state.attacked;
        // Any NPC on top of the player wanders off unless it was the last attacked and the player is busy.
        const busy = mob >= 0 || item >= 0;
        if (cover !== NOT_COVERED && (cover === MULTIPLE || !busy || cover !== attacked)) return;
        const shift = target !== undefined && engine.coveredBy(state.mobs, 0, target) !== NOT_COVERED;
        const cost = Math.min(state.costs[k], least + (shift ? npcClickCost : 1));
        const index =
          mob >= 0 ? engine.chase(mob, after[mob], state.tile) : arena.moveOf[state.tile * arena.count + target];
        const { mid, to } = arena.moves[state.tile][index];
        const moved = after.slice();
        if (to !== state.tile) {
          if (mid >= 0) engine.punch(moved, mid);
          engine.punch(moved, to);
        }
        // On the item's tile the pickup finishes, and the player is left just standing there.
        const done = item >= 0 && target === state.tile;
        const left = done && !fullInventory ? state.left & ~(1 << item) : state.left;
        const key = `${moved.join()}/${to}/${attacked}/${left}`;
        if (!next.has(key))
          next.set(key, { mobs: moved, tile: to, attacked, left, costs: intents.map(() => Infinity) });
        const { costs } = next.get(key);
        const now = done ? to : k;
        costs[now] = Math.min(costs[now], cost);
      });
    });
    layer = next;
    layer.forEach((state) => {
      const key = [state.tile, ...Array.from(state.mobs, mobTile)].join();
      ends.set(key, Math.min(ends.get(key) ?? Infinity, ...state.costs));
      if (engine.coveredBy(state.mobs, 0, state.tile) !== NOT_COVERED) return;
      const after = new Int32Array(n);
      engine.stepMobs(state.mobs, 0, state.tile, after);
      if (state.mobs.some((mob, i) => mobTile(mob) !== mobTile(after[i]))) return;
      const resting = state.costs.filter((_, k) => {
        const { to, mob } = intents[k];
        return mob === undefined
          ? to === state.tile
          : arena.moves[state.tile][engine.chase(mob, after[mob], state.tile)].to === state.tile;
      });
      ends.set(`${key},settled`, Math.min(ends.get(`${key},settled`) ?? Infinity, ...resting));
    });
  }
  return ends;
}

test.each([
  { name: "without items", itemCount: 0, fullInventory: false },
  { name: "with items", itemCount: 2, fullInventory: false },
  { name: "with items and a full inventory", itemCount: 2, fullInventory: true },
])("clicks under an NPC count double, and brute force finds the same fewest $name", ({ itemCount, fullInventory }) => {
  const arena = getArena();
  const kinds = Object.keys(MOB_STATS) as MobKind[];
  const seen = { compared: 0, dearer: 0, shifted: 0, took: 0, settled: 0 };
  for (let seed = FIRST_SEED; seed < FIRST_SEED + 12; seed++) {
    const next = mulberry32(seed);
    const player = arena.point(next(arena.count));
    const near = Array.from({ length: arena.count }, (_, id) => arena.point(id)).filter(
      ({ x, y }) => Math.max(Math.abs(x - player.x), Math.abs(y - player.y)) <= 3,
    );
    const mobs: MobSpec[] = [];
    while (mobs.length < 2) {
      const spec: MobSpec = { kind: kinds[next(kinds.length)], ...near[next(near.length)] };
      try {
        new Simulation([spec], player);
        mobs.push(spec);
      } catch {
        // Does not fit; draw again.
      }
    }
    const ticks = 3;
    const items = itemCount ? [near[next(near.length)], near[next(near.length)]] : [];
    const base: Problem = { mobs, player, items, fullInventory, goal: {} };
    const double = Array.from(bruteForce(base, ticks, 2)).filter(([, cost]) => cost < Infinity);
    const single = bruteForce(base, ticks, 1);
    const without = itemCount ? bruteForce({ ...base, items: [] }, ticks, 2) : null;
    for (let i = 0; i < 25 && double.length; i++) {
      // Favour ends that items make cheaper, or else that the rule makes dearer.
      const dearer = double.filter(([key, cost]) =>
        without ? cost < (without.get(key) ?? Infinity) : cost > single.get(key),
      );
      const pool = i % 2 && dearer.length ? dearer : double;
      const [key, clicks] = pool[next(pool.length)];
      const settled = key.endsWith("settled");
      const [tile, ...at] = key
        .replace(",settled", "")
        .split(",")
        .map((id) => arena.point(Number(id)));
      const goal = { player: [tile], mobs: at.map((point) => ({ at: [point] })), settled };
      for (const npcClickCost of [1, 2] as const) {
        const problem: Problem = { ...base, goal, maxTicks: ticks, minimise: ["clicks"], npcClickCost };
        const { status, solution } = solve(problem);
        const least = npcClickCost === 1 ? single.get(key) : clicks;
        expect({ seed, key, status }).toEqual({ seed, key, status: "optimal" });
        expect({ seed, key, npcClickCost, clicks: solution.clicks }).toEqual({
          seed,
          key,
          npcClickCost,
          clicks: least,
        });
        if (solution.steps.some((step) => step.shift)) seen.shifted++;
        if (solution.steps.some((step) => step.action?.type === "take")) seen.took++;
        if (settled) seen.settled++;
        seen.compared++;
      }
      if (clicks > single.get(key)) seen.dearer++;
    }
  }
  expect(seen.compared).toBeGreaterThan(300);
  expect(seen.dearer).toBeGreaterThan(10);
  expect(seen.shifted).toBeGreaterThan(20);
  if (itemCount) expect(seen.took).toBeGreaterThan(20);
  expect(seen.settled).toBeGreaterThan(20);
});

test("clicks past the javelin instead of inside it", () => {
  const { mobs, player } = problemFromUrls("https://los.colosim.com/?11082.07075.#2055");
  const { solution } = solve({
    mobs,
    player,
    noHeal: {},
    attackEvery: 5,
    goal: {
      overlap: [{ mobs: [0, 1], tiles: 3 }],
      mobs: [null, { los: true }],
      settled: true,
      keepsAttacking: true,
    },
  });
  expect(solution).toMatchObject({ ticks: 8, clicks: 7 });
  expect(solution.steps.some((step) => step.shift)).toBe(false);
});

test("pulls a javelin one tile into its neighbour from behind the pillar", () => {
  const problem = problemFromUrls(
    "https://los.colosim.com/?14102.11102.#2567",
    "https://los.colosim.com/?13112.11112.#3085",
  );
  const items = [
    { x: 12, y: 12 },
    { x: 15, y: 12 },
  ].map(fromLosPoint);
  const goal = { mobs: problem.goal.mobs, settled: true };
  expect(solve({ ...problem, items, goal, maxTicks: 13 })).toMatchObject({
    status: "optimal",
    solution: { ticks: 11, clicks: 5 },
  });
});

test("with zero tick loss, never does worse than random play that kept attacking", () => {
  const arena = getArena();
  const kinds = Object.keys(MOB_STATS) as MobKind[];
  let compared = 0;
  let repeated = 0;
  for (let seed = FIRST_SEED * 20; seed <= LAST_SEED * 20; seed++) {
    const next = mulberry32(seed);
    const player = arena.point(next(arena.count));
    const near = Array.from({ length: arena.count }, (_, id) => arena.point(id)).filter(
      ({ x, y }) => Math.max(Math.abs(x - player.x), Math.abs(y - player.y)) <= 3,
    );
    const mobs: MobSpec[] = [];
    while (mobs.length < 2) {
      const spec: MobSpec = { kind: kinds[next(kinds.length)], ...near[next(near.length)] };
      try {
        new Simulation([spec], player);
        mobs.push(spec);
      } catch {
        // Does not fit; draw again.
      }
    }
    const attackEvery = 2 + next(4);
    const items = seed % 2 ? [near[next(near.length)]] : [];
    const fullInventory = seed % 4 === 1;
    const problem: Problem = { mobs, player, items, fullInventory, attackEvery, goal: {}, maxTicks: 0 };
    const simulation = new Simulation(mobs, player, 1, items, attackEvery, fullInventory);
    const actions: Action[] = [];
    const length = 3 + next(5);
    try {
      while (actions.length < length) {
        const roll = next(8);
        const under = simulation.engine.coveredBy(simulation.mobs, 0, simulation.player);
        let action: Action = null;
        if (under >= 0 ? roll < 6 : roll < 3) action = { type: "attack", mob: under >= 0 ? under : next(2) };
        else if (roll === 3) action = { type: "walk", to: arena.point(simulation.mobs[next(2)] & 0x3ff) };
        else if (roll === 4) action = { type: "walk", to: near[next(near.length)] };
        else if (items.length && roll > 5) action = { type: "take", item: 0 };
        simulation.step(action);
        actions.push(action);
      }
    } catch {
      // The position before the illegal action is still a valid target.
    }
    if (actions.length === 0) continue;
    const played = replay(problem, actions);
    if (!losesNoTicks(played, attackEvery)) continue;
    const end = played.steps[played.steps.length - 1];
    problem.maxTicks = actions.length;
    problem.goal = { player: [end.player], mobs: end.mobs.map(({ x, y }) => ({ at: [{ x, y }] })) };
    if (healTicks(problem, played).length === 0) problem.noHeal = {};
    for (const criterion of ["ticks", "clicks"] as Criterion[]) {
      const { status, solution } = solve({ ...problem, minimise: [criterion] });
      expect({ seed, status }).toEqual({ seed, status: "optimal" });
      expect({ seed, ok: solution[criterion] <= played[criterion] }).toEqual({ seed, ok: true });
      if (problem.noHeal) expect({ seed, heals: healTicks(problem, solution) }).toEqual({ seed, heals: [] });
      expect({ seed, ok: losesNoTicks(solution, attackEvery) }).toEqual({ seed, ok: true });
      if (solution.steps.filter((step) => step.hit >= 0).length > 1) repeated++;
    }
    compared++;
  }
  expect(compared).toBeGreaterThan(80);
  expect(repeated).toBeGreaterThan(20);
});

test("stacks without losing a tick, and the trainer agrees", () => {
  const problem = { ...problemFromUrls(MINOTAUR_START, MINOTAUR_STACKED), attackEvery: 5 };
  problem.goal.keepsAttacking = true;
  const { status, solution } = solve(problem);
  expect(status).toBe("optimal");
  expect(solution).toMatchObject({ ticks: 11, clicks: 8 });
  expect(solution.steps.map((step) => step.hit)).toEqual([-1, 0, -1, -1, -1, -1, 0, -1, -1, -1, -1]);

  const trainer = new TrainerHarness(problem.mobs, problem.player, false);
  for (const { action, shift: _, ...expected } of solution.steps) expect(trainer.step(action)).toEqual(expected);
  // The next attack still lands on time, with both NPCs in place.
  const after = trainer.step({ type: "attack", mob: 0 });
  expect(after.hit).toBe(0);
  const last = solution.steps[10];
  expect(after.mobs.map(({ x, y }) => ({ x, y }))).toEqual(last.mobs.map(({ x, y }) => ({ x, y })));
});

test("overlaps a minotaur and a javelin by three tiles without it ever healing", () => {
  const { mobs, player } = problemFromUrls(MINOTAUR_START);
  const goal = {
    overlap: [{ mobs: [0, 1] as [number, number], tiles: 3 }],
    mobs: [null, { los: true }],
    settled: true,
  };
  const problem: Problem = { mobs, player, goal, noHeal: {}, maxClicks: 5, maxTicks: 12 };
  const { status, solution } = solve(problem);
  expect(status).toBe("optimal");
  expect(solution).toMatchObject({ ticks: 12, clicks: 5 });

  const steady = solve({
    ...problem,
    maxClicks: undefined,
    attackEvery: 5,
    goal: { ...goal, keepsAttacking: true },
  });
  expect(steady).toMatchObject({ status: "optimal", solution: { ticks: 10, clicks: 8 } });

  for (const { steps } of [solution, steady.solution]) {
    const trainer = new TrainerHarness(mobs, player, false);
    let wounded = false;
    for (const { action, shift: _, ...expected } of steps) {
      const actual = trainer.step(action);
      expect(actual).toEqual(expected);
      // Off cooldown at the end of a tick means it was ready but could not attack.
      if (wounded) expect(actual.mobs[1].delay).toBeGreaterThan(0);
      if (actual.hit === 0) wounded = true;
    }
    // The steady one only ever hits the minotaur, so there is nothing to heal.
    expect(wounded).toBe(steps === solution.steps);
    // The trainer agrees that waiting there keeps the minotaur attacking.
    for (let tick = 0; tick < 6; tick++) expect(trainer.step(null).mobs[1].delay).toBeGreaterThan(0);
  }
});

test("dragging under the minotaur stacks it whichever way it steps", () => {
  const { mobs, player } = problemFromUrls("https://los.colosim.com/?11082.07075.#2055");
  const walk = (x: number, y: number): Action => ({ type: "walk", to: fromLosPoint({ x, y }) });
  const attack: Action = { type: "attack", mob: 0 };
  const actions = [walk(10, 6), null, walk(12, 6), attack, walk(13, 6), attack, null];
  for (let first = 0; first < 4; first++) {
    for (let second = 0; second < 4; second++) {
      const wander: number[][] = [];
      wander[1] = [0, first];
      wander[2] = [0, second]; // Only matters after a step east, which leaves the player under it.
      const problem: Problem = { mobs, player, goal: {}, attackEvery: 5 };
      const solution = replay(problem, actions, wander);
      expect(losesNoTicks(solution, 5)).toBe(true);
      expect(healTicks(problem, solution)).toEqual([]);
      const trainer = new TrainerHarness(mobs, player, false);
      solution.steps.forEach(({ action, wander: way, shift: _, ...expected }) => {
        expect(trainer.step(action, way)).toEqual(expected);
      });
      const end = solution.steps[6];
      expect(end.mobs[0]).toMatchObject(fromLosPoint({ x: 11, y: 8 }));
      expect(end.mobs[1]).toMatchObject(fromLosPoint({ x: 11, y: 6 }));
      // It holds, and the next attack lands on time without a heal.
      const after = [attack, null].map((action) => trainer.step(action));
      expect(after[1].hit).toBe(0);
      expect(after[1].mobs[1]).toMatchObject(fromLosPoint({ x: 11, y: 6 }));
      expect(after[1].mobs[1].delay).toBeGreaterThan(0);
    }
  }
});

// Click the far javelin and let the run there go under the minotaur, from each row beside the pillar.
// Only the sidestep before the last attack has to be a shift-click, and in row 8 sometimes the first step.
test.each([
  { row: 8, ticks: 8, clicks: ["attack", null, "10,6", "14,6", "attack", "13,6", "attack", null] },
  { row: 9, ticks: 8, clicks: ["6,7", "attack", null, "14,7", "attack", "13,7", "attack", null] },
  { row: 10, ticks: 8, clicks: ["7,8", "attack", null, "14,7", "attack", "13,7", "attack", null] },
  { row: 11, ticks: 9, clicks: ["7,8", null, "attack", null, "14,7", "attack", "13,7", "attack", null] },
])("an attack dragged under the minotaur from row $row works on every roll", ({ row, ticks, clicks }) => {
  const start = problemFromUrls(MINOTAUR_START);
  const mobs = [{ ...start.mobs[0], ...fromLosPoint({ x: 11, y: row }) }, start.mobs[1]];
  const player = fromLosPoint({ x: 7, y: row });
  const problem: Problem = { mobs, player, goal: {}, attackEvery: 5 };
  const actions = clicks.map((click): Action => {
    if (click === null) return null;
    if (click === "attack") return { type: "attack", mob: 0 };
    const [x, y] = click.split(",").map(Number);
    return { type: "walk", to: fromLosPoint({ x, y }) };
  });
  let rolls = 0;
  const play = (wander: number[][]) => {
    let risky = 0;
    try {
      const simulation = new Simulation(mobs, player);
      for (; risky < actions.length; risky++) simulation.step(actions[risky], wander[risky]);
    } catch {
      // Under the minotaur on this tick: branch on each way it can step.
      for (let way = 0; way < 4; way++) {
        const next = wander.slice();
        next[risky] = [0, way];
        play(next);
      }
      return;
    }
    rolls++;
    const solution = replay(problem, actions, wander);
    expect(solution.clicks).toBeLessThanOrEqual(row === 8 ? 8 : 7);
    expect(losesNoTicks(solution, 5)).toBe(true);
    expect(healTicks({ ...problem, mobs }, solution)).toEqual([]);
    const trainer = new TrainerHarness(mobs, player, false);
    solution.steps.forEach(({ action, wander: way, shift: _, ...expected }) => {
      expect(trainer.step(action, way)).toEqual(expected);
    });
    const [javelin, minotaur] = solution.steps[ticks - 1].mobs;
    expect({ dx: minotaur.x - javelin.x, dy: minotaur.y - javelin.y }).toEqual({ dx: 0, dy: -2 });
    // Leave the attack running: the stack holds and no further attack or minotaur swing is missed.
    const due = solution.steps.map((step) => step.hit).lastIndexOf(0) + 6;
    for (let tick = ticks + 1; tick <= due; tick++) {
      const { hit, mobs: now } = trainer.step(null);
      expect(hit).toBe(tick === due ? 0 : -1);
      expect(now.map(({ x, y }) => ({ x, y }))).toEqual([javelin, minotaur].map(({ x, y }) => ({ x, y })));
      expect(now[1].delay).toBeGreaterThan(0);
    }
  };
  play([]);
  expect(rolls).toBeGreaterThan(3);
});
