import { writeFileSync } from "fs";

import { MOB_STATS } from "./engine";
import type { MobSpec } from "./engine";
import { fromLosPoint, parsePosition, positionUrl, problemFromUrls, toLosPoint } from "./losUrl";
import { solve } from "./solver";
import { renderViewer } from "./viewer";
import type { Criterion, Problem } from "./solver";

const USAGE = `Usage: npm run solve -- <start link> [goal link] [options]
  --min clicks                 fewest clicks first (default: fewest ticks)
  --max-ticks N  --max-clicks N
  --any-player                 ignore the player's tile in the goal link
  --max-los N                  at most N NPCs may see the player at the end
  --stack                      all NPCs of the same size end on one tile
  --direct                     fast heuristic for --stack (not proven optimal)
  --items x,y;x,y              ground items available for red-x (link coordinates)
  --full-inventory             items stay on the floor, so they can be clicked every tick
  --free-items N               let the solver place N ground items
  --settled                    end state must hold without further input
  --overlap A,B,N              NPCs number A and B end up sharing exactly N tiles
  --no-heal                    after you hit another NPC, minotaurs off cooldown must always be able to attack you
  --no-tick-loss N             attack an NPC every N ticks (first within N), e.g. 5
  --npc-click-cost N           what a click on a tile under an NPC counts for (default 2: it is a shift-click)
  --range N                    weapon range for attack-clicks (default 1)
  --html FILE                  also write an animated replay of the solve
  --time N                     time limit in seconds (default 30)`;

function stackGroups(mobs: MobSpec[]): number[][] {
  return [1, 2, 3]
    .map((size) => mobs.map((_, i) => i).filter((i) => MOB_STATS[mobs[i].kind].size === size))
    .filter((group) => group.length > 1);
}

function main(argv: string[]) {
  const urls: string[] = [];
  const options: Record<string, string> = {};
  const switches = ["any-player", "settled", "stack", "direct", "no-heal", "full-inventory"];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) urls.push(argv[i]);
    else if (switches.includes(argv[i].slice(2))) options[argv[i].slice(2)] = "true";
    else options[argv[i].slice(2)] = argv[++i];
  }
  if (urls.length === 0) throw new Error(USAGE);
  const number = (name: string) => (options[name] === undefined ? undefined : Number(options[name]));

  const problem = problemFromUrls(urls[0], urls[1]);
  if (options["any-player"]) delete problem.goal.player;
  problem.goal.settled = !!options.settled;
  if (options.stack) problem.goal.stacked = stackGroups(problem.mobs);
  problem.direct = !!options.direct;
  problem.freeItems = number("free-items");
  problem.items = options.items?.split(";").map((item) => {
    const [x, y] = item.split(",").map(Number);
    return fromLosPoint({ x, y });
  });
  problem.fullInventory = !!options["full-inventory"];
  problem.goal.maxLos = number("max-los");
  problem.minimise = options.min?.split(",") as Criterion[] | undefined;
  problem.maxTicks = number("max-ticks");
  problem.maxClicks = number("max-clicks");
  if (options.overlap) {
    const [a, b, tiles] = options.overlap.split(",").map(Number);
    problem.goal.overlap = [{ mobs: [a - 1, b - 1], tiles }];
  }
  if (options["no-heal"]) problem.noHeal = {};
  problem.attackEvery = number("no-tick-loss");
  problem.goal.keepsAttacking = problem.attackEvery !== undefined;
  problem.playerRange = number("range");
  problem.npcClickCost = number("npc-click-cost") as Problem["npcClickCost"];
  if (![undefined, 1, 2].includes(problem.npcClickCost)) throw new Error("--npc-click-cost must be 1 or 2");
  const seconds = number("time");
  if (seconds !== undefined) problem.timeLimitMs = seconds * 1000;

  const { status, solution, stats } = solve(problem);
  console.log(`${status} in ${stats.ms}ms (${stats.nodes} nodes, ${stats.mobStates} NPC states)`);
  if (!solution) return;
  console.log(`${solution.ticks} ticks, ${solution.clicks} clicks\n`);
  const kinds = parsePosition(urls[0]).mobs.map((mob) => mob.kind);
  const show = (point: { x: number; y: number }) => {
    const { x, y } = toLosPoint(point);
    return `(${x},${y})`;
  };
  if (solution.items.length) console.log(`items on the floor: ${solution.items.map(show).join(" ")}\n`);
  let clicks = 0;
  console.log("tick clicks");
  solution.steps.forEach((step, i) => {
    const { action } = step;
    const input = !action
      ? ""
      : action.type === "walk"
        ? `${step.shift ? "shift-" : ""}click ${show(action.to)}`
        : action.type === "attack"
          ? `attack ${kinds[action.mob]} #${action.mob + 1}`
          : `${step.shift ? "shift-" : ""}take item ${show(solution.items[action.item])}`;
    if (action) clicks += step.shift ? problem.npcClickCost ?? 2 : 1;
    const mobs = step.mobs.map((mob, m) => `${kinds[m]}${show(mob)}${mob.los ? "*" : ""}`).join(" ");
    console.log(
      `${String(i + 1).padStart(4)} ${(action ? String(clicks) : "").padStart(6)}  ${input.padEnd(22)} player${show(step.player).padEnd(8)} ${mobs}` +
        (step.attacks ? `  [${step.attacks} attack${step.attacks > 1 ? "s" : ""}]` : "") +
        (step.hit >= 0 ? `  you hit ${kinds[step.hit]} #${step.hit + 1}` : ""),
    );
  });
  if (options.html) {
    const name = kinds.join(" + ");
    writeFileSync(options.html, renderViewer([{ name, problem, solution }]));
    console.log(`\nanimated replay: ${options.html}`);
  }
  const last = solution.steps[solution.steps.length - 1];
  if (last) console.log(`\n* sees the player\n${positionUrl(kinds, last.mobs, last.player)}`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
