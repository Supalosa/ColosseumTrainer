import { Collision } from "osrs-sdk";

import { getArena } from "../arena";
import { MOB_STATS, Simulation } from "../engine";
import type { Action, MobKind, MobSpec } from "../engine";
import { mulberry32 } from "./random";
import { TrainerHarness } from "./trainerHarness";

// Sweep more of the space with e.g. PARITY_SEEDS=1000-1200. Ranges can run in parallel.
const [FIRST_SEED, LAST_SEED] = (process.env.PARITY_SEEDS ?? "1-40").split("-").map(Number);
const KINDS = Object.keys(MOB_STATS) as MobKind[];

describe("solver engine matches the trainer", () => {
  const arena = getArena();

  test("terrain is identical", () => {
    const { region } = new TrainerHarness([], { x: 17, y: 24 }, false);
    for (let id = 0; id < arena.count; id++) {
      const { x, y } = arena.point(id);
      expect(Collision.collidesWithAnyEntities(region, x, y, 1)).toBe(false);
      for (const [dx, dy] of [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ]) {
        const walkable = arena.idAt[(y + dy) * 64 + x + dx] >= 0;
        expect(Collision.collidesWithAnyEntities(region, x + dx, y + dy, 1)).toBe(!walkable);
      }
    }
  });

  test("random play stays in lockstep", () => {
    const seen = { ticks: 0, attacks: 0, redX: 0, hits: 0, wandered: 0, stacked: 0 };
    for (let seed = FIRST_SEED; seed <= LAST_SEED; seed++) {
      const next = mulberry32(seed);
      const spawning = next(2) === 0;
      const player = arena.point(next(arena.count));
      const specs: MobSpec[] = [];
      const count = 1 + next(5);
      // Crowd half of the episodes around the player so NPCs clip into each other.
      const nearby = Array.from({ length: arena.count }, (_, id) => id).filter((id) => {
        const { x, y } = arena.point(id);
        return seed % 2 === 0 || Math.max(Math.abs(x - player.x), Math.abs(y - player.y)) <= 6;
      });
      while (specs.length < count) {
        const kind = KINDS[next(KINDS.length)];
        const spec: MobSpec = { kind, ...arena.point(nearby[next(nearby.length)]), spawning, delay: spawning ? 3 : 0 };
        if (kind === "manticore") spec.charged = next(2) === 0;
        try {
          new Simulation([spec], player);
          specs.push(spec);
        } catch {
          // Footprint overlaps terrain; draw again.
        }
      }

      const ours = new Simulation(specs, player);
      const trainer = new TrainerHarness(specs, player, spawning);
      const isUnder = (i: number) => {
        const mob = ours.snapshot().mobs[i];
        const at = arena.point(ours.player);
        const { size } = MOB_STATS[specs[i].kind];
        return at.x >= mob.x && at.x < mob.x + size && at.y <= mob.y && at.y > mob.y - size;
      };
      for (let tick = 0; tick < 40; tick++) {
        let action: Action = null;
        const under = specs.map((_, i) => i).filter(isUnder);
        // Under an NPC, either hold it or let it step in a random but known direction.
        const wander = under.length > 1 || (under.length === 1 && next(3) === 0) ? specs.map(() => next(4)) : undefined;
        if (wander) seen.wandered++;
        if (under.length === 1 && !wander) {
          action = { type: "attack", mob: under[0] };
          seen.redX++;
        } else if (next(3) === 0) {
          const mob = next(count);
          const choice = next(4);
          if (choice === 0) action = { type: "attack", mob };
          else if (choice === 1) action = { type: "walk", to: arena.point(next(arena.count)) };
          // Mostly run at NPCs, since clipping is the subtle part.
          else action = { type: "walk", to: arena.point(ours.mobs[mob] & 0x3ff) };
        }
        const expected = trainer.step(action, wander);
        const actual = ours.step(action, wander);
        expect({ seed, tick, ...actual }).toEqual({ seed, tick, ...expected });
        seen.ticks++;
        seen.attacks += actual.attacks;
        if (actual.hit >= 0) seen.hits++;
        for (let i = 0; i < count; i++) {
          for (let j = 0; j < i; j++) if (ours.engine.covers(i, ours.mobs[i], ours.mobs[j] & 0x3ff)) seen.stacked++;
        }
      }
    }
    // Guard against the test silently not exercising the interesting cases.
    expect(seen.ticks).toBeGreaterThan(500);
    expect(seen.attacks).toBeGreaterThan(50);
    expect(seen.wandered).toBeGreaterThan(20);
    expect(seen.hits).toBeGreaterThan(50);
    expect(seen.redX).toBeGreaterThan(10);
    expect(seen.stacked).toBeGreaterThan(10);
  });
});
