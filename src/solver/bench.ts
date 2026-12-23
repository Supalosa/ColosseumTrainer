import { Engine } from "./engine";
import { fromLosPoint, problemFromUrls } from "./losUrl";
import { solve } from "./solver";
import type { Problem } from "./solver";

const minotaur = problemFromUrls(
  "https://los.colosim.com/?11112.07075.#2823",
  "https://los.colosim.com/?11112.12125.#3339",
);
const javelins: Problem = {
  ...problemFromUrls("https://los.colosim.com/?13112.11112.#3085"),
  goal: { stacked: [[0, 1]] },
  direct: true,
};
const items = [
  { x: 16, y: 12 },
  { x: 14, y: 8 },
].map(fromLosPoint);

const cases: [string, Problem][] = [
  ["minotaur into javelin", minotaur],
  ["two javelins, items placed", { ...javelins, items }],
  ["two javelins, solver places items", { ...javelins, freeItems: 2 }],
];

const tablesFrom = process.hrtime.bigint();
const engine = new Engine(["javelin", "minotaur", "shaman", "manticore"]);
console.log(`terrain tables: ${Number(process.hrtime.bigint() - tablesFrom) / 1e6}ms`);

const mobs = engine.encode([
  { kind: "javelin", x: 21, y: 20 },
  { kind: "minotaur", x: 17, y: 16 },
  { kind: "shaman", x: 25, y: 30 },
  { kind: "manticore", x: 28, y: 28 },
]);
const out = new Int32Array(4);
const rounds = 3_000_000;
const stepsFrom = process.hrtime.bigint();
for (let i = 0; i < rounds; i++) engine.stepMobs(mobs, 0, i % engine.arena.count, out);
console.log(`4-NPC tick: ${(Number(process.hrtime.bigint() - stepsFrom) / rounds).toFixed(0)}ns`);

for (const [name, problem] of cases) {
  const times: number[] = [];
  let last = solve(problem);
  for (let i = 0; i < 5; i++) times.push((last = solve(problem)).stats.ms);
  times.sort((a, b) => a - b);
  const { status, solution, stats } = last;
  console.log(
    `${name}: ${status} ${solution?.ticks} ticks ${solution?.clicks} clicks, median ${times[2]}ms, ${stats.nodes} nodes`,
  );
}
