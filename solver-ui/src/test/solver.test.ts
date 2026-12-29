import { describe, expect, test, vi } from "vitest";
import { frames } from "../../../src/solver/frames";
import { Simulation, WANDER } from "../../../src/solver/engine";
import type { Action } from "../../../src/solver/engine";
import { fromLosPoint, toLosPoint } from "../../../src/solver/losUrl";
import { replay, solve } from "../../../src/solver/solver";
import { getArena } from "../../../src/solver/arena";
import { LineOfSight } from "../lineOfSight";
import type { Playback } from "../overlay";
import { buildProblem, DEFAULT_SETTINGS, overlapChoices } from "../problem";
import type { Settings } from "../problem";
import type { Coordinates } from "../types";
import { decodeURL } from "../utils";

function board(link: string) {
  const los = new LineOfSight();
  const { mobs, playerCoordinates } = decodeURL(new URL(link));
  los.load(mobs, playerCoordinates?.[0] ?? null);
  return los;
}

/** The board plays solves with its own simulation, so check it against the solver's on every tick. */
function expectSameTicks(los: LineOfSight, playback: Playback) {
  los.showPlayback(playback);
  playback.frames.forEach((frame, tick) => {
    los.seekPlayback(tick);
    expect(los._getMobs().map((m) => [m[0], m[1], Math.max(0, m[5])])).toEqual(
      frame.mobs.map((m) => [m.x, m.y, m.delay]),
    );
    expect(los.selected).toEqual([frame.player.x, frame.player.y]);
    const order = (tiles: Coordinates[]) => tiles.map(String).sort();
    expect(order(los.clearedTiles())).toEqual(order(frame.cleared.map(({ x, y }) => [x, y])));
  });
  los.stopPlayback();
}

function solveBoard(los: LineOfSight, settings: Partial<Settings>) {
  const problem = buildProblem(los, { ...DEFAULT_SETTINGS, ...settings });
  const { status, solution } = solve(problem);
  expect(status).toBe("optimal");
  expectSameTicks(los, { frames: frames(problem, solution!) });
  return [solution!.ticks, solution!.clicks];
}

const TWO_JAVELINS = "https://los.colosim.com/?14102.11102.#2567";

describe("solving what is on the board", () => {
  test("minotaur onto a javelin with zero tick loss and no heals", () => {
    const los = board("https://los.colosim.com/?11082.07075.#2055");
    expect(solveBoard(los, { weaponSpeed: 5, noHeal: true })).toEqual([8, 7]);
  });

  test("two javelins with one item, to exact tiles", () => {
    const los = board(TWO_JAVELINS);
    los.items = [[12, 12]];
    const [east, west] = los._getMobs();
    los.goals.set(east, [13, 11]);
    los.goals.set(west, [11, 11]);
    expect(solveBoard(los, { goal: "tiles", holds: false })).toEqual([11, 6]);
  });

  test("a full inventory keeps the item, and each click on it keeps the NPC still", () => {
    // Beside a javelin, with an item under it.
    const los = board("https://los.colosim.com/?14102.20202.#2571");
    los.items = [[15, 9]];
    los.goalPlayer = [15, 9];
    const problem = buildProblem(los, { ...DEFAULT_SETTINGS, goal: "tiles", fullInventory: true });
    const take: Action = { type: "take", item: 0 };
    const actions: Action[] = [{ type: "attack", mob: 0 }, take, take, take, take, take];
    const played = frames(problem, replay(problem, actions));
    expect(played[6]).toMatchObject({ player: { x: 15, y: 9 }, items: [{ x: 15, y: 9 }], redX: true });
    expect(played[6].mobs[0]).toMatchObject({ x: 14, y: 10 });
    expectSameTicks(los, { frames: played });
    // Once it is no longer clicked, the NPC can step off.
    expect(() => replay(problem, [...actions, null])).toThrow("move randomly");
    expect(() => replay({ ...problem, fullInventory: false }, actions)).toThrow("No such item");
  });

  test("solving starts from the layout, however far it was stepped", () => {
    const los = board(TWO_JAVELINS);
    const fresh = buildProblem(los, DEFAULT_SETTINGS);
    los.step();
    los.selected = [9, 12];
    los.step();
    expect(buildProblem(los, DEFAULT_SETTINGS)).toEqual(fresh);
  });

  test("says what is wrong with a layout", () => {
    const los = board(TWO_JAVELINS);
    expect(() => buildProblem(los, { ...DEFAULT_SETTINGS, pair: [1, 1] })).toThrow("two different NPCs");
    expect(() => buildProblem(los, { ...DEFAULT_SETTINGS, goal: "tiles" })).toThrow("Set end tiles");
    los.selected = [9, 9];
    expect(() => buildProblem(los, DEFAULT_SETTINGS)).toThrow("The player is not on the arena floor");
    expect(() => buildProblem(new LineOfSight(), DEFAULT_SETTINGS)).toThrow("Add some NPCs");
  });

  test("overlap choices follow the NPC sizes", () => {
    const [a, b] = board("https://los.colosim.com/?14102.11103.#2567")._getMobs();
    expect(overlapChoices(a, b).map(({ tiles }) => tiles)).toEqual([4, 2, 1]);
    expect(overlapChoices(a, a).map(({ tiles }) => tiles)).toEqual([9, 6, 4, 3, 2, 1]);
  });
});

test("the board and the solver have the same walls", () => {
  const los = new LineOfSight();
  const arena = getArena();
  const different: string[] = [];
  for (let x = 0; x < 34; x++) {
    for (let y = 0; y < 34; y++) {
      let floor = true;
      try {
        arena.tile(fromLosPoint({ x, y }));
      } catch {
        floor = false;
      }
      if (floor === los["isPillar"](x, y)) different.push(`${x},${y}`);
    }
  }
  expect(different).toEqual([]);
});

test("the board and the solver play random clicks the same way", () => {
  let seed = 7;
  const next = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return (seed >> 8) % n;
  };
  const arena = getArena();
  const seen = { stacked: 0, held: 0, wandered: 0, ticks: 0 };
  for (let round = 0; round < 150; round++) {
    // Around the north-west pillar, where NPCs get in each other's way.
    const spots: Coordinates[] = [
      [4, 14],
      [8, 14],
      [12, 14],
      [12, 10],
      [12, 6],
      [8, 6],
      [4, 7],
      [16, 9],
    ];
    const count = 2 + next(3);
    const tokens = Array.from({ length: count }, () => {
      const [[x, y]] = spots.splice(next(spots.length), 1);
      return `${String(x).padStart(2, "0")}${String(y).padStart(2, "0")}${[1, 2, 2, 3, 5, 5, 6][next(7)]}.`;
    });
    const los = board(`https://los.colosim.com/?${tokens.join("")}#${7 + 10 * 256}`);
    const problem = buildProblem(los, DEFAULT_SETTINGS);
    const sim = new Simulation(problem.mobs, problem.player);
    los.selected = [7, 10];
    const rolls: number[] = [];
    const dice = vi.spyOn(Math, "random").mockImplementation(() => rolls.shift()!);
    let active = false;
    for (let tick = 0; tick < 25; tick++) {
      let action: Action = null;
      if (next(3) === 0) action = { type: "attack", mob: next(count) };
      else if (next(2) === 0) {
        const at = arena.point(sim.player);
        const to = { x: at.x + next(9) - 4, y: at.y + next(9) - 4 };
        try {
          arena.tile(to);
          action = { type: "walk", to };
        } catch {
          // Not a floor tile.
        }
      }
      if (action) active = action.type === "attack";
      if (action?.type === "attack") los.redX = los._getMobs()[action.mob];
      const ways = problem.mobs.map(() => next(4));
      const covered = problem.mobs.map((_, i) => sim.engine.covers(i, sim.mobs[i], sim.player));
      // The board rolls only for NPCs that wander, in turn order.
      rolls.length = 0;
      covered.forEach((is, i) => {
        if (!is) return;
        if (active && los.redX === los._getMobs()[i]) seen.held++;
        else {
          rolls.push((ways[i] + 0.5) / WANDER.length);
          seen.wandered++;
        }
      });
      const { mobs, player } = sim.step(action, ways);
      los["simulateTick"](active);
      const label = `round ${round} tick ${tick} ${tokens.join("")}`;
      expect(
        los._getMobs().map((m) => [m[0], m[1], Math.max(0, m[5])]),
        label,
      ).toEqual(mobs.map((m) => [toLosPoint(m).x, toLosPoint(m).y, m.delay]));
      const to = toLosPoint(player);
      los.selected = [to.x, to.y];
      los["movePlayer"](sim.passedThrough < 0 ? null : toLosPoint(arena.point(sim.passedThrough)));
      seen.ticks++;
      for (let i = 0; i < count; i++) {
        for (let j = 0; j < i; j++) {
          if (sim.engine.overlap(i, sim.mobs[i] & 0x3ff, j, sim.mobs[j] & 0x3ff) > 0) seen.stacked++;
        }
      }
    }
    dice.mockRestore();
  }
  expect(seen.ticks).toBe(150 * 25);
  expect(Math.min(seen.stacked, seen.held, seen.wandered)).toBeGreaterThan(50);
});

test("stepping by hand stacks NPCs once the player has run through one", () => {
  const los = board(TWO_JAVELINS);
  los.items = [[12, 12]];
  los.goals.set(los._getMobs()[0], [13, 11]);
  los.goals.set(los._getMobs()[1], [11, 11]);
  const problem = buildProblem(los, { ...DEFAULT_SETTINGS, goal: "tiles", holds: false });
  const { solution } = solve(problem);
  // Nothing but player tiles and the red-x: the board works out the tiles in between.
  los.redX = los._getMobs()[1];
  for (const step of solution!.steps) {
    los.step();
    const { x, y } = toLosPoint(step.player);
    los.selected = [x, y];
  }
  expect(los._getMobs().map((m) => [m[0], m[1]])).toEqual([
    [13, 11],
    [11, 11],
  ]);
});
