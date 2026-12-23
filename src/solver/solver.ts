import type { Point } from "./arena";
import { Engine, MOB_STATS, mobDelay, mobTile, MULTIPLE, NOT_COVERED, Simulation, TILE_MASK } from "./engine";
import type { Action, MobSpec, Snapshot } from "./engine";

export type Criterion = "ticks" | "clicks";

export type Goal = {
  /** Acceptable player tiles. */
  player?: Point[];
  /** Per NPC, in input order: acceptable tiles and/or whether it can see the player. */
  mobs?: ({ at?: Point[]; los?: boolean } | null)[];
  /** Groups of NPCs (by index) that must share the same tile. */
  stacked?: number[][];
  /** Pairs of NPCs (by index) whose footprints must overlap by exactly this many tiles. */
  overlap?: { mobs: [number, number]; tiles: number }[];
  /** At most this many NPCs may see the player. */
  maxLos?: number;
  /** The player has stopped and no NPC moves again without further input. */
  settled?: boolean;
  /**
   * With `attackEvery`: attacking some NPC straight after the end lands the next
   * attack on time, and no NPC moves before it does.
   */
  keepsAttacking?: boolean;
};

export type Problem = {
  mobs: MobSpec[];
  player: Point;
  goal: Goal;
  /** Ground items that can be clicked to red-x. */
  items?: Point[];
  /** Let the solver choose where this many ground items lie. */
  freeItems?: number;
  /**
   * Heuristic for `goal.stacked`: assume the NPCs being stacked never drift apart
   * and that one of them walks onto the other in a single run, once the player has
   * cleared its way. Orders of magnitude faster, but can miss unusual solutions.
   */
  direct?: boolean;
  /** What to minimise, most important first. Omitted criteria are appended. */
  minimise?: Criterion[];
  maxTicks?: number;
  maxClicks?: number;
  /** Player weapon range, which decides where an attack-click stops running. */
  playerRange?: number;
  /**
   * Zero tick loss with a weapon of this speed: the player attacks some NPC within
   * this many ticks of the start, then again exactly this often until the end.
   */
  attackEvery?: number;
  /**
   * Once the player has hit anything but a minotaur, minotaurs may never heal:
   * whenever one is off cooldown the player has to be where it can attack them.
   * With `near`, being under it or at a corner counts as well, although it cannot
   * attack there.
   */
  noHeal?: { near?: boolean };
  /**
   * What a click on a tile or item under an NPC counts for. The default is 2, since
   * it has to be a shift-click. Attacking an NPC is always one click.
   */
  npcClickCost?: 1 | 2;
  timeLimitMs?: number;
  maxNodes?: number;
};

export type Solution = {
  ticks: number;
  /** Shift-clicks count for Problem.npcClickCost. */
  clicks: number;
  items: Point[];
  /** `shift` marks clicks on a tile that an NPC was standing on. */
  steps: (Snapshot & { action: Action; wander?: number[]; shift?: boolean })[];
};

export type SolveResult = {
  /**
   * "optimal" and "infeasible" are proven. "direct" is the best solution (or none)
   * under the assumptions of Problem.direct. "limit" means the budget ran out and
   * any solution is merely the best seen.
   */
  status: "optimal" | "infeasible" | "direct" | "limit";
  solution: Solution | null;
  stats: { ms: number; nodes: number; mobStates: number; expansions: number };
};

const DEFAULT_ORDER: Criterion[] = ["ticks", "clicks"];
const UNKNOWN = -2;

class LimitReached extends Error {
  readonly limit = true;
}

const hash = (value: number) => {
  let h = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
};

/** Growable int32 column. */
class Column {
  data: Int32Array;
  constructor(capacity = 1024) {
    this.data = new Int32Array(capacity);
  }
  reserve(length: number) {
    if (length <= this.data.length) return;
    const grown = new Int32Array(Math.max(length, this.data.length * 2));
    grown.set(this.data);
    this.data = grown;
  }
}

/** Hash-consed store of fixed-width int32 records. Equal records share an id. */
class InternTable {
  length = 0;
  readonly rows: Column;
  private slots = new Int32Array(1 << 12).fill(-1);
  constructor(private readonly width: number) {
    this.rows = new Column(width * 1024);
  }

  intern(record: Int32Array): number {
    const { width } = this;
    if (this.length * 2 >= this.slots.length) this.rehash();
    const mask = this.slots.length - 1;
    let slot = this.hashOf(record, 0) & mask;
    for (; this.slots[slot] >= 0; slot = (slot + 1) & mask) {
      const base = this.slots[slot] * width;
      let k = 0;
      while (k < width && this.rows.data[base + k] === record[k]) k++;
      if (k === width) return this.slots[slot];
    }
    this.rows.reserve((this.length + 1) * width);
    for (let k = 0; k < width; k++) this.rows.data[this.length * width + k] = record[k];
    this.slots[slot] = this.length;
    return this.length++;
  }

  private hashOf(data: Int32Array, base: number) {
    let h = 0;
    for (let k = 0; k < this.width; k++) h = hash(data[base + k] ^ Math.imul(h, 0x9e3779b1));
    return h;
  }

  private rehash() {
    this.slots = new Int32Array(this.slots.length * 2).fill(-1);
    const mask = this.slots.length - 1;
    for (let id = 0; id < this.length; id++) {
      let slot = this.hashOf(this.rows.data, id * this.width) & mask;
      while (this.slots[slot] >= 0) slot = (slot + 1) & mask;
      this.slots[slot] = id;
    }
  }
}

type Label = {
  node: number;
  /** Clicks spent to reach this node, and every intent the player may hold at that cost. */
  clicks: number;
  intents: Uint32Array;
  predecessors: Edge[];
};
/**
 * One tick's outcome: the move taken, then the items left and red-x hold after it.
 * `consumed` is the item picked up on this tick, or -1.
 */
type Edge = Choice & { label: Label };
type Finish = Edge & { intents: Uint32Array; ticks: number; clicks: number };
type Choice = { move: number; items: number; hold: number; phase: number; consumed: number };

const MAX_ITEMS = 8;
const MAX_WEAPON_SPEED = 7;
const DEFAULT_WEAPON_SPEED = 5;
/** Phase bit: an NPC that a minotaur could heal has been hit. */
const WOUNDED = 16;
const INVALID = -1;

/**
 * Exact search over a fixed NPC line-up.
 *
 * A node is (NPC state, player tile, items left, red-x hold). Clicks are deliberately not part of it:
 * running to any tile is achievable by clicking every tick, so the minimum time
 * is found on nodes alone (`reach`). `label` then replays only the nodes that lie
 * on a solution and works out the fewest clicks, tracking the player's possible
 * intents (destination tile, NPC being attacked, or item) as a bitset.
 *
 * The hold is 0 for none, 1+i while NPC i is the last one red-x'd, or 1+n+i when
 * the player is also resting on a picked up item, which keeps the red-x active. It is dropped as soon as it
 * can no longer matter.
 *
 * With `attackEvery` a node also holds the attack phase: 1..speed is the number of
 * ticks until the next attack is due, and speed+1..2*speed the same for the first
 * attack, which may also come early. With only `noHeal` it is the weapon cooldown
 * instead, until the first hit that matters sets WOUNDED.
 */
class Search {
  readonly engine: Engine;
  expansions = 0;
  private readonly mobStates: InternTable;
  private readonly nodes = new InternTable(2);
  // Per node, filled on first expansion.
  private readonly nextMobs = new Column();
  private readonly cover = new Column();
  // Per node, per reach() call.
  private readonly stamp = new Column();
  private readonly live = new Column();
  private epoch = 0;

  private readonly scratch: Int32Array;
  private readonly punched: Int32Array;
  private readonly key = new Int32Array(2);
  private readonly words: number;
  private readonly moveMasks: (Uint32Array[] | undefined)[] = [];
  private readonly playerGoal: Uint8Array | null;
  /** Lower bound on ticks for the player to reach a goal tile. */
  private readonly playerBound: Uint8Array;
  private readonly mobGoals: (Uint8Array | null)[];
  private readonly mobBounds: (Uint8Array | null)[];
  private readonly mobStateBound = new Column();
  private readonly blindSpots = new Map<number, Uint8Array>();
  private root: number;
  private items: number[] = [];
  /** Relaxation used to bound free item placement: an item is wherever it is needed. */
  private itemsAnywhere = false;
  // Choices out of the node last passed to `choose`.
  private readonly choiceMove: number[] = [];
  private readonly choiceItems: number[] = [];
  private readonly choiceHold: number[] = [];
  private readonly choicePhase: number[] = [];
  private choiceCount = 0;
  private readonly shiftSets = new Map<number, Uint32Array>();
  private readonly weaponSpeed: number;
  private readonly deadline: number;
  private readonly maxNodes: number;

  constructor(
    private readonly problem: Problem,
    private readonly order: Criterion[],
    startedAt: number,
  ) {
    this.engine = new Engine(
      problem.mobs.map((mob) => mob.kind),
      problem.playerRange ?? 1,
      (kind) => kind === "minotaur" && !!problem.noHeal,
    );
    this.weaponSpeed = problem.attackEvery ?? 0;
    if (this.weaponSpeed > MAX_WEAPON_SPEED)
      throw new Error(`Weapon speeds above ${MAX_WEAPON_SPEED} are not supported`);
    const { arena, n } = this.engine;
    this.mobStates = new InternTable(Math.max(1, n));
    this.scratch = new Int32Array(Math.max(1, n));
    this.punched = new Int32Array(Math.max(1, n));
    this.words = Math.ceil((arena.count + n + MAX_ITEMS + 1) / 32);
    this.deadline = startedAt + (problem.timeLimitMs ?? 30_000);
    this.maxNodes = problem.maxNodes ?? 8_000_000;

    const { goal } = problem;
    if ((goal.mobs?.length ?? 0) > n) throw new Error("Goal describes more NPCs than the starting position");
    const tileSet = (points: Point[]) => {
      const set = new Uint8Array(arena.count);
      points.forEach((point) => (set[arena.tile(point)] = 1));
      return set;
    };
    /** For every tile, `measure` to its nearest goal tile. */
    const bound = (set: Uint8Array, measure: (from: number, to: number) => number) =>
      Uint8Array.from(set, (_, from) => {
        let least = 255;
        for (let to = 0; to < arena.count; to++) if (set[to]) least = Math.min(least, measure(from, to));
        return least;
      });
    this.playerGoal = goal.player ? tileSet(goal.player) : null;
    this.playerBound = this.playerGoal
      ? bound(this.playerGoal, (from, to) => Math.ceil(arena.dist[from * arena.count + to] / 2))
      : new Uint8Array(arena.count);
    this.mobGoals = problem.mobs.map((_, i) => {
      const at = goal.mobs?.[i]?.at;
      return at ? tileSet(at) : null;
    });
    this.mobBounds = this.mobGoals.map((set) =>
      set
        ? bound(set, (from, to) =>
            Math.max(Math.abs(arena.x[from] - arena.x[to]), Math.abs(arena.y[from] - arena.y[to])),
          )
        : null,
    );
    const start = this.scratch;
    start.set(this.engine.encode(problem.mobs));
    this.root = this.internNode(this.mobStates.intern(start), arena.tile(problem.player), 0, 0, this.firstPhase);
  }

  setItems(items: number[]) {
    this.shiftSets.clear();
    if (items.length > MAX_ITEMS) throw new Error(`At most ${MAX_ITEMS} items are supported`);
    this.items = items;
    this.root = this.internNode(
      this.mobStateOf(this.root),
      this.tileOf(this.root),
      (1 << items.length) - 1,
      0,
      this.firstPhase,
    );
  }

  private mobStateOf(node: number) {
    return this.nodes.rows.data[node * 2];
  }
  private tileOf(node: number) {
    return this.nodes.rows.data[node * 2 + 1] & TILE_MASK;
  }
  private itemsOf(node: number) {
    return (this.nodes.rows.data[node * 2 + 1] >> 10) & 0xff;
  }
  private holdOf(node: number) {
    return (this.nodes.rows.data[node * 2 + 1] >> 18) & 0xff;
  }
  private phaseOf(node: number) {
    return this.nodes.rows.data[node * 2 + 1] >> 26;
  }
  private get firstPhase() {
    return this.weaponSpeed * 2;
  }
  private get tracksPhase() {
    return this.weaponSpeed > 0 || !!this.problem.noHeal;
  }
  /** Phase after a tick spent attacking NPC `target` in range (-1 for none), or INVALID if an attack is missed. */
  private nextPhase(phase: number, target: number): number {
    if (!this.tracksPhase) return 0;
    const speed = this.weaponSpeed;
    const wounded = phase & WOUNDED;
    const left = phase & 15;
    if (speed === 0 && wounded) return WOUNDED;
    const ready = left <= 1 || (speed > 0 && left > speed);
    if (ready && target >= 0) {
      const wounds = !!this.problem.noHeal && this.engine.kinds[target] !== "minotaur";
      if (speed === 0) return wounds ? WOUNDED : DEFAULT_WEAPON_SPEED;
      return speed | (wounds ? WOUNDED : wounded);
    }
    if (speed === 0) return Math.max(0, left - 1);
    return left === 1 || left === speed + 1 ? INVALID : (left - 1) | wounded;
  }
  /** Intent bit for a player who picked up an item and stopped, red-x still held. */
  private get idleIntent() {
    return this.engine.arena.count + this.engine.n + MAX_ITEMS;
  }

  /** Fewest ticks any solution could take. */
  private get startBound() {
    return Math.max(
      1,
      this.boundOf(this.mobStateOf(this.root)),
      this.playerBound[this.rootTile],
      this.directBound(this.root),
    );
  }

  get nodeCount() {
    return this.nodes.length;
  }
  get mobStateCount() {
    return this.mobStates.length;
  }

  /** Best solution within the caps, or null if there is none within maxTicks. */
  run(maxTicks: number, maxClicks: number): Finish | null {
    const bound = this.startBound;
    for (let horizon = bound; horizon <= maxTicks; horizon++) {
      const layers = this.reach(horizon);
      if (!layers) continue;
      const finish = this.label(horizon, horizon, maxClicks, layers);
      if (finish) return finish;
      // Quickest route breaks the click cap (or cannot stop in time): time can
      // now be worth spending, so clicks must be tracked on every node.
      return this.label(maxTicks, horizon, maxClicks, null);
    }
    return null;
  }

  isSolvedAtStart(): boolean {
    return this.isGoal(this.root);
  }

  private get rootTile() {
    return this.tileOf(this.root);
  }

  private internNode(mobs: number, tile: number, items: number, hold: number, phase: number): number {
    this.key[0] = mobs;
    this.key[1] = tile | (items << 10) | (hold << 18) | (phase << 26);
    const before = this.nodes.length;
    const node = this.nodes.intern(this.key);
    if (node === before) {
      if (node >= this.maxNodes) throw new LimitReached();
      for (const column of [this.nextMobs, this.cover, this.stamp]) {
        column.reserve(node + 1);
      }
      this.live.reserve(node + 1);
      this.nextMobs.data[node] = UNKNOWN;
    }
    return node;
  }

  /** Run the NPC half of the tick for a node, assuming the player red-x's any NPC on top of them. */
  private expand(node: number) {
    if (this.nextMobs.data[node] !== UNKNOWN) return;
    if ((++this.expansions & 0xfff) === 0 && Date.now() > this.deadline) throw new LimitReached();
    const { engine } = this;
    const base = this.mobStateOf(node) * engine.n;
    const tile = this.tileOf(node);
    const mobs = this.mobStates.rows.data;
    this.cover.data[node] = engine.coveredBy(mobs, base, tile);
    engine.stepMobs(mobs, base, tile, this.scratch);
    this.nextMobs.data[node] = this.mobStates.intern(this.scratch);
  }

  /** Whether a minotaur gets to heal on the tick taken out of an expanded node. */
  private heals(node: number): boolean {
    const { noHeal } = this.problem;
    if (!noHeal || !(this.phaseOf(node) & WOUNDED)) return false;
    const { arena, kinds, n } = this.engine;
    const { x, y } = arena;
    const tile = this.tileOf(node);
    for (let i = 0; i < n; i++) {
      if (kinds[i] !== "minotaur") continue;
      const mob = this.mobStates.rows.data[this.nextMobs.data[node] * n + i];
      if (mobDelay(mob) !== 0) continue; // On cooldown, or it has just attacked.
      if (!noHeal.near) return true;
      const dx = x[tile] - x[mobTile(mob)];
      const dy = y[mobTile(mob)] - y[tile];
      const { size } = MOB_STATS.minotaur;
      if (dx < -1 || dx > size || dy < -1 || dy > size) return true;
    }
    return false;
  }

  /** Lower bound on ticks for every NPC to reach its goal tile, given one tile per tick. */
  private boundOf(mobState: number): number {
    const { data } = this.mobStateBound;
    if (mobState < data.length && data[mobState] > 0) return data[mobState] - 1;
    let least = 0;
    for (let i = 0; i < this.engine.n; i++) {
      const bounds = this.mobBounds[i];
      if (bounds) least = Math.max(least, bounds[mobTile(this.mobStates.rows.data[mobState * this.engine.n + i])]);
    }
    for (const group of this.problem.goal.stacked ?? []) {
      const { x, y } = this.engine.arena;
      const tiles = group.map((i) => mobTile(this.mobStates.rows.data[mobState * this.engine.n + i]));
      for (const a of tiles) {
        for (const b of tiles) {
          least = Math.max(least, Math.ceil(Math.max(Math.abs(x[a] - x[b]), Math.abs(y[a] - y[b])) / 2));
        }
      }
    }
    for (const { mobs } of this.problem.goal.overlap ?? []) {
      const { arena, kinds } = this.engine;
      const [a, b] = mobs.map((i) => mobTile(this.mobStates.rows.data[mobState * this.engine.n + i]));
      const touching = Math.max(...mobs.map((i) => MOB_STATS[kinds[i]].size)) - 1;
      const apart = Math.max(Math.abs(arena.x[a] - arena.x[b]), Math.abs(arena.y[a] - arena.y[b]));
      least = Math.max(least, Math.ceil((apart - touching) / 2));
    }
    this.mobStateBound.reserve(mobState + 1);
    this.mobStateBound.data[mobState] = least + 1;
    return least;
  }

  /** Direct mode: whether this tick pushed two NPCs that should stack further apart. */
  private driftsApart(node: number): boolean {
    if (!this.problem.direct) return false;
    const { arena, n } = this.engine;
    const mobs = this.mobStates.rows.data;
    const before = this.mobStateOf(node) * n;
    const after = this.nextMobs.data[node] * n;
    if (before === after) return false;
    const gap = (axis: Uint8Array, base: number, a: number, b: number) =>
      Math.abs(axis[mobTile(mobs[base + a])] - axis[mobTile(mobs[base + b])]);
    for (const group of this.problem.goal.stacked ?? []) {
      for (const a of group) {
        for (const b of group) {
          if (gap(arena.x, after, a, b) > gap(arena.x, before, a, b)) return true;
          if (gap(arena.y, after, a, b) > gap(arena.y, before, a, b)) return true;
        }
      }
    }
    return false;
  }

  /**
   * Path length from every tile to where `mover` cannot see the player and would
   * step towards `target`, while `target` stays put. A target that tries to move
   * claims its tiles again, which only a last step taken before it can beat.
   */
  private blindSpotDistance(mover: number, tile: number, target: number, targetTile: number): Uint8Array {
    const { n } = this.engine;
    const key = ((mover * n + target) * 1024 + tile) * 1024 + targetTile;
    let field = this.blindSpots.get(key);
    if (field) return field;
    const { arena } = this.engine;
    const dx = arena.x[targetTile] - arena.x[tile];
    const dy = arena.y[targetTile] - arena.y[tile];
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    const mustHold = Math.max(Math.abs(dx), Math.abs(dy)) > 1 || target < mover;
    const targets: number[] = [];
    for (let at = 0; at < arena.count; at++) {
      const helps =
        (sx !== 0 && Math.sign(arena.x[at] - arena.x[tile]) === sx) ||
        (sy !== 0 && Math.sign(arena.y[at] - arena.y[tile]) === sy);
      if (!helps || this.engine.covers(mover, tile, at) || this.engine.hasLos(mover, tile, at)) continue;
      const holds = this.engine.hasLos(target, targetTile, at) || this.engine.covers(target, targetTile, at);
      if (holds || !mustHold) targets.push(at);
    }
    field = new Uint8Array(arena.count).fill(255);
    for (let from = 0; from < arena.count; from++) {
      for (const to of targets) field[from] = Math.min(field[from], arena.dist[from * arena.count + to]);
    }
    this.blindSpots.set(key, field);
    return field;
  }

  /**
   * Direct mode: least ticks to stack every group from this node. One NPC of a
   * pair must sweep over the other, so the player has to run over each tile of it
   * that still clips, then get out of the first one's sight on the right side.
   */
  private directBound(node: number): number {
    if (!this.problem.direct) return 0;
    const { engine } = this;
    const { arena, n } = engine;
    const mobs = this.mobStates.rows.data;
    const base = this.mobStateOf(node) * n;
    const player = this.tileOf(node);
    let bound = 0;
    for (const group of this.problem.goal.stacked ?? []) {
      for (let p = 1; p < group.length; p++) {
        for (let q = 0; q < p; q++) {
          let least = 255;
          for (const [mover, target] of [
            [group[p], group[q]],
            [group[q], group[p]],
          ]) {
            const from = mobTile(mobs[base + mover]);
            const to = mobTile(mobs[base + target]);
            if (from === to) {
              least = 0;
              break;
            }
            const dx = arena.x[to] - arena.x[from];
            const dy = arena.y[to] - arena.y[from];
            const field = this.blindSpotDistance(mover, from, target, to);
            let clipped = 0;
            let nearest = 255;
            let exit = 255;
            engine.forEachClippedTile(target, mobs[base + target], (tile) => {
              if (engine.covers(mover, mobs[base + mover], tile)) return;
              clipped++;
              nearest = Math.min(nearest, arena.dist[player * arena.count + tile]);
              exit = Math.min(exit, field[tile]);
            });
            const run = clipped === 0 ? field[player] : nearest + clipped - 1 + exit;
            least = Math.min(least, Math.ceil(run / 2) + Math.max(Math.abs(dx), Math.abs(dy)));
          }
          bound = Math.max(bound, least);
        }
      }
    }
    return bound;
  }

  /** Node after taking a move out of an expanded node, accounting for erased clip flags. */
  private successor(node: number, move: number, items: number, hold: number, phase: number): number {
    const { engine } = this;
    const tile = this.tileOf(node);
    const { mid, to } = engine.arena.moves[tile][move];
    let mobs = this.nextMobs.data[node];
    if (to !== tile && engine.n > 1) {
      const base = mobs * engine.n;
      for (let i = 0; i < engine.n; i++) this.punched[i] = this.mobStates.rows.data[base + i];
      const midChanged = mid >= 0 && engine.punch(this.punched, mid);
      if (engine.punch(this.punched, to) || midChanged) mobs = this.mobStates.intern(this.punched);
    }
    return this.internNode(mobs, to, items, hold, phase);
  }

  private choiceSuccessor(node: number, c: number): number {
    return this.successor(node, this.choiceMove[c], this.choiceItems[c], this.choiceHold[c], this.choicePhase[c]);
  }

  /** List the distinct outcomes available from an expanded node in the choice arrays; returns how many. */
  private choose(node: number): number {
    const { arena, n } = this.engine;
    const tile = this.tileOf(node);
    const cover = this.cover.data[node];
    const left = this.itemsOf(node);
    const hold = this.holdOf(node);
    const held = hold === 0 ? -1 : (hold - 1) % n;
    const idlePhase = this.nextPhase(this.phaseOf(node), -1);
    this.choiceCount = 0;
    if (cover === MULTIPLE) return 0; // Only one NPC can be held; the others wander.
    if (cover === NOT_COVERED || this.itemsAnywhere) {
      // Walking off cancels the red-x, but an item click can still bring it back.
      const kept = left && held >= 0 ? held + 1 : 0;
      for (let k = 0; k < arena.moves[tile].length; k++) this.addChoice(k, left, kept, idlePhase);
      if (this.itemsAnywhere && !this.tracksPhase) return this.choiceCount;
    }
    // Without items left, attacking off an NPC is just another way to move.
    if (cover !== NOT_COVERED) this.addAttack(node, cover);
    else if (left || this.tracksPhase) for (let i = 0; i < n; i++) this.addAttack(node, i);

    if (cover !== NOT_COVERED && cover !== held) return this.choiceCount;
    const stay = arena.moveOf[tile * arena.count + tile];
    for (let j = 0; j < this.items.length; j++) {
      if ((left & (1 << j)) === 0) continue;
      if (this.items[j] === tile) {
        const after = left & ~(1 << j);
        this.addChoice(stay, after, this.idleHold(held, after, cover), idlePhase);
      } else if (held >= 0) {
        this.addChoice(arena.moveOf[tile * arena.count + this.items[j]], left, held + 1, idlePhase);
      }
    }
    if (hold > n) this.addChoice(stay, left, this.idleHold(held, left, cover), idlePhase);
    return this.choiceCount;
  }

  private idleHold(held: number, items: number, cover: number) {
    return held >= 0 && (items !== 0 || cover === held) ? 1 + this.engine.n + held : 0;
  }

  private addAttack(node: number, mob: number) {
    const left = this.itemsOf(node);
    const move = this.chase(node, mob);
    this.addChoice(move, left, left ? mob + 1 : 0, this.attackPhase(node, mob, move));
  }

  /** Attack phase after spending a tick attacking an NPC, which moves the player along `move`. */
  private attackPhase(node: number, mob: number, move: number): number {
    if (!this.tracksPhase) return 0;
    const state = this.mobStates.rows.data[this.nextMobs.data[node] * this.engine.n + mob];
    const { to } = this.engine.arena.moves[this.tileOf(node)][move];
    return this.nextPhase(this.phaseOf(node), this.engine.canHit(mob, state, to) ? mob : -1);
  }

  private addChoice(move: number, items: number, hold: number, phase: number) {
    if (phase === INVALID) return;
    const { choiceMove, choiceItems, choiceHold, choicePhase } = this;
    for (let c = 0; c < this.choiceCount; c++) {
      if (choiceHold[c] !== hold || choicePhase[c] !== phase) continue;
      if (choiceMove[c] === move && choiceItems[c] === items) return;
    }
    choiceMove[this.choiceCount] = move;
    choiceItems[this.choiceCount] = items;
    choicePhase[this.choiceCount] = phase;
    choiceHold[this.choiceCount++] = hold;
  }

  private chase(node: number, mob: number): number {
    const state = this.mobStates.rows.data[this.nextMobs.data[node] * this.engine.n + mob];
    return this.engine.chase(mob, state, this.tileOf(node));
  }

  private isGoal(node: number): boolean {
    const { engine } = this;
    const { goal } = this.problem;
    const mobState = this.mobStateOf(node);
    const tile = this.tileOf(node);
    if (this.playerGoal && !this.playerGoal[tile]) return false;
    let visible = 0;
    for (let i = 0; i < engine.n; i++) {
      const at = mobTile(this.mobStates.rows.data[mobState * engine.n + i]);
      const wanted = this.mobGoals[i];
      if (wanted && !wanted[at]) return false;
      const los = engine.hasLos(i, at, tile);
      if (los) visible++;
      const wantedLos = goal.mobs?.[i]?.los;
      if (wantedLos !== undefined && wantedLos !== los) return false;
    }
    for (const group of goal.stacked ?? []) {
      const at = (i: number) => mobTile(this.mobStates.rows.data[mobState * engine.n + i]);
      if (group.some((i) => at(i) !== at(group[0]))) return false;
    }
    for (const { mobs, tiles } of goal.overlap ?? []) {
      const [a, b] = mobs.map((i) => mobTile(this.mobStates.rows.data[mobState * engine.n + i]));
      if (engine.overlap(mobs[0], a, mobs[1], b) !== tiles) return false;
    }
    if (goal.maxLos !== undefined && visible > goal.maxLos) return false;
    if (goal.settled) {
      // NPC movement depends only on positions, so one motionless tick means
      // motionless forever.
      this.expand(node);
      if (this.cover.data[node] !== NOT_COVERED) return false;
      for (let i = 0; i < engine.n; i++) {
        const before = this.mobStates.rows.data[mobState * engine.n + i];
        const after = this.mobStates.rows.data[this.nextMobs.data[node] * engine.n + i];
        if (mobTile(before) !== mobTile(after)) return false;
      }
    }
    return !goal.keepsAttacking || this.keepsAttacking(node);
  }

  private keepsAttacking(goal: number): boolean {
    const { n } = this.engine;
    if (!this.weaponSpeed) return true;
    for (let i = 0; i < n; i++) {
      let node = goal;
      for (;;) {
        this.expand(node);
        const cover = this.cover.data[node];
        if ((cover !== NOT_COVERED && cover !== i) || this.heals(node)) break;
        const mobs = this.mobStates.rows.data;
        const before = this.mobStateOf(node) * n;
        const after = this.nextMobs.data[node] * n;
        let still = true;
        for (let k = 0; k < n; k++) still = still && mobTile(mobs[before + k]) === mobTile(mobs[after + k]);
        if (!still) break;
        const move = this.chase(node, i);
        const phase = this.attackPhase(node, i, move);
        if (phase === INVALID) break;
        if ((phase & 15) === this.weaponSpeed) return true;
        node = this.successor(node, move, this.itemsOf(node), 0, phase);
      }
    }
    return false;
  }

  /**
   * Breadth-first sweep for solutions taking exactly `horizon` ticks, ignoring
   * clicks. Returns the nodes on such solutions, by tick, or null. `within`
   * restricts each tick to states known to lie on a relaxed solution.
   *
   * States already seen on an earlier tick are skipped, which is only sound while
   * no shorter horizon has a solution; pass `revisit` to keep slower routes too.
   */
  private reach(horizon: number, within?: Set<number>[], revisit = false): number[][] | null {
    let epoch = ++this.epoch;
    const { moves } = this.engine.arena;
    const layers: number[][] = [[this.root]];
    this.stamp.data[this.root] = epoch;
    for (let t = 0; t < horizon; t++) {
      const next: number[] = [];
      const remaining = horizon - t - 1;
      if (revisit) epoch = ++this.epoch;
      for (const node of layers[t]) {
        this.expand(node);
        if (this.boundOf(this.nextMobs.data[node]) > remaining) continue;
        if (this.driftsApart(node) || this.heals(node)) continue;
        const options = moves[this.tileOf(node)];
        for (let c = this.choose(node) - 1; c >= 0; c--) {
          const move = this.choiceMove[c];
          if (this.playerBound[options[move].to] > remaining) continue;
          const to = this.choiceSuccessor(node, c);
          if (within && !within[t + 1].has(this.positionKey(to))) continue;
          if (this.stamp.data[to] === epoch || this.directBound(to) > remaining) continue;
          this.stamp.data[to] = epoch;
          next.push(to);
        }
      }
      if (next.length === 0) return null;
      layers.push(next);
    }

    let live = layers[horizon].filter((node) => this.isGoal(node));
    if (live.length === 0) return null;
    // Walk back, keeping only nodes that lead to a goal at exactly the horizon.
    const result: number[][] = new Array(horizon + 1);
    result[horizon] = live;
    for (let t = horizon - 1; t >= 0; t--) {
      this.mark(live);
      const liveTiles = new Uint8Array(this.engine.arena.count);
      for (const node of live) liveTiles[this.tileOf(node)] = 1;
      live = layers[t].filter((node) => {
        if (this.boundOf(this.nextMobs.data[node]) > horizon - t - 1) return false;
        const options = moves[this.tileOf(node)];
        for (let c = this.choose(node) - 1; c >= 0; c--) {
          const move = this.choiceMove[c];
          if (!liveTiles[options[move].to]) continue;
          if (this.live.data[this.choiceSuccessor(node, c)] === this.epoch) return true;
        }
        return false;
      });
      result[t] = live;
    }
    return result;
  }

  private positionKey(node: number) {
    return this.mobStateOf(node) * 1024 + this.tileOf(node);
  }

  private mark(nodes: number[]) {
    this.epoch++;
    for (const node of nodes) this.live.data[node] = this.epoch;
  }

  /** Bitset of destination tiles that produce each move from a tile. */
  private masksFrom(tile: number): Uint32Array[] {
    let masks = this.moveMasks[tile];
    if (!masks) {
      const { arena } = this.engine;
      masks = arena.moves[tile].map(() => new Uint32Array(this.words));
      for (let to = 0; to < arena.count; to++) masks[arena.moveOf[tile * arena.count + to]][to >> 5] |= 1 << (to & 31);
      this.moveMasks[tile] = masks;
    }
    return masks;
  }

  /** Intents that would keep the player where they are next tick. */
  private restingIntents(node: number): Uint32Array {
    const { arena, n } = this.engine;
    const tile = this.tileOf(node);
    const resting = new Uint32Array(this.words);
    resting[tile >> 5] |= 1 << (tile & 31);
    this.expand(node);
    if (this.holdOf(node) > n) resting[this.idleIntent >> 5] |= 1 << (this.idleIntent & 31);
    for (let i = 0; i < n; i++) {
      if (arena.moves[tile][this.chase(node, i)].to !== tile) continue;
      resting[(arena.count + i) >> 5] |= 1 << ((arena.count + i) & 31);
    }
    return resting;
  }

  /** Intents that need a shift-click from this node: tiles and items that an NPC is on top of. */
  private shiftIntents(node: number): Uint32Array {
    const mobState = this.mobStateOf(node);
    const known = this.shiftSets.get(mobState);
    if (known) return known;
    const found = new Uint32Array(this.words);
    if (this.problem.npcClickCost !== 1) {
      const { arena } = this.engine;
      const under = (tile: number) =>
        this.engine.coveredBy(this.mobStates.rows.data, mobState * this.engine.n, tile) !== NOT_COVERED;
      const add = (intent: number) => (found[intent >> 5] |= 1 << (intent & 31));
      for (let tile = 0; tile < arena.count; tile++) if (under(tile)) add(tile);
      this.items.forEach((tile, j) => under(tile) && add(arena.count + this.engine.n + j));
    }
    this.shiftSets.set(mobState, found);
    return found;
  }

  /**
   * Whether reaching a node with these intents offers anything over the labels it
   * already has. From the cheapest one, any intent can be clicked afresh for one
   * click, or two if an NPC is on it. So only intents an NPC has since moved onto
   * are worth one click more than the cheapest, and nothing is worth two.
   */
  private isUseful(labels: Label[] | undefined, node: number, clicks: number, intents: Uint32Array): boolean {
    if (!labels) return true;
    let least = Infinity;
    for (const label of labels) least = Math.min(least, label.clicks);
    if (clicks > least + 1) return false;
    const shift = clicks > least ? this.shiftIntents(node) : null;
    for (let w = 0; w < this.words; w++) {
      let left = shift ? intents[w] & shift[w] : intents[w];
      for (const label of labels) if (label.clicks <= clicks) left &= ~label.intents[w];
      if (left !== 0) return true;
    }
    return false;
  }

  /** Forward pass that tracks clicks. */
  private label(horizon: number, firstGoal: number, maxClicks: number, live: number[][] | null): Finish | null {
    const { arena } = this.engine;
    const { words } = this;
    const start = new Uint32Array(words);
    start[this.rootTile >> 5] |= 1 << (this.rootTile & 31);
    let layer: Label[] = [{ node: this.root, clicks: 0, intents: start, predecessors: [] }];
    /** Without a live set, drop labels no better than one seen on an earlier tick. */
    const best = live ? null : new Map<number, Label[]>();
    const mask = new Uint32Array(words);
    // The intents behind an outcome, split by what they cost: still held, clicked, or shift-clicked.
    const byCost = [new Uint32Array(words), new Uint32Array(words), new Uint32Array(words)];

    for (let t = 0; t < horizon; t++) {
      if (live) this.mark(live[t + 1]);
      const remaining = horizon - t - 1;
      const next = new Map<number, Label[]>();
      let finish: Finish | null = null;
      for (const from of layer) {
        if ((++this.expansions & 0x3ff) === 0 && Date.now() > this.deadline) throw new LimitReached();
        this.expand(from.node);
        if (this.boundOf(this.nextMobs.data[from.node]) > remaining) continue;
        if (this.driftsApart(from.node) || this.heals(from.node)) continue;
        const tile = this.tileOf(from.node);
        const shift = this.shiftIntents(from.node);

        for (const choice of this.choices(from.node)) {
          const { move, items, hold, phase, consumed } = choice;
          if (this.playerBound[arena.moves[tile][move].to] > remaining) continue;
          this.intentsFor(from.node, choice, mask);
          const [kept, clicked, shifted] = byCost;
          let anyKept = 0;
          let anyClicked = 0;
          let anyShifted = 0;
          for (let w = 0; w < words; w++) anyKept |= kept[w] = mask[w] & from.intents[w];
          if (from.clicks < maxClicks) {
            // Being idle is a state to remain in, not something to click.
            mask[this.idleIntent >> 5] &= ~(1 << (this.idleIntent & 31));
            for (let w = 0; w < words; w++) {
              anyClicked |= clicked[w] = mask[w] & ~shift[w];
              anyShifted |= shifted[w] = mask[w] & shift[w];
            }
            if (from.clicks + 1 === maxClicks) anyShifted = 0;
          }
          if ((anyKept | anyClicked | anyShifted) === 0) continue;
          const possible = [anyKept !== 0, anyClicked !== 0, anyShifted !== 0];
          const to = this.successor(from.node, move, items, hold, phase);
          if (live ? this.live.data[to] !== this.epoch : this.directBound(to) > remaining) continue;

          if (t + 1 >= firstGoal && this.isGoal(to)) {
            const resting = this.problem.goal.settled && consumed < 0 ? this.restingIntents(to) : null;
            for (let cost = 0; cost < 3; cost++) {
              if (!possible[cost]) continue;
              const intents = resting ? intersect(byCost[cost], resting) : byCost[cost].slice();
              if (!intents) continue;
              const candidate = { ...choice, label: from, intents, ticks: t + 1, clicks: from.clicks + cost };
              if (!finish || this.compare(candidate, finish) < 0) finish = candidate;
              break;
            }
          }
          if (remaining === 0) continue;

          for (let cost = 0; cost < 3; cost++) {
            // Nothing is worth two clicks more than another way to the same node: see isUseful.
            if (!possible[cost] || (cost === 2 && anyKept !== 0)) continue;
            const clicks = from.clicks + cost;
            let intents = byCost[cost];
            if (consumed >= 0) {
              // Having picked up the item, the player is simply standing on its tile.
              intents = new Uint32Array(words);
              const standing = hold === 0 ? tile : this.idleIntent;
              intents[standing >> 5] |= 1 << (standing & 31);
            }
            const labels = next.get(to);
            if (!this.isUseful(labels, to, clicks, intents)) continue;
            if (best && !this.isUseful(best.get(to), to, clicks, intents)) continue;
            const edge = { ...choice, label: from };
            const existing = labels?.find((label) => label.clicks === clicks);
            if (existing) {
              for (let w = 0; w < words; w++) existing.intents[w] |= intents[w];
              existing.predecessors.push(edge);
              continue;
            }
            const label: Label = { node: to, clicks, intents: intents.slice(), predecessors: [edge] };
            if (labels) labels.push(label);
            else next.set(to, [label]);
          }
        }
      }
      if (finish) return finish;
      if (next.size === 0) return null;
      layer = [];
      next.forEach((labels, node) => {
        // A cheaper way here may have turned up after a dearer one.
        let least = Infinity;
        for (const label of labels) least = Math.min(least, label.clicks);
        for (const label of labels) if (label.clicks <= least + 1) layer.push(label);
        const known = best?.get(node);
        if (known) known.push(...labels);
        else best?.set(node, labels);
      });
    }
    return null;
  }

  private choices(node: number): Choice[] {
    const left = this.itemsOf(node);
    return Array.from({ length: this.choose(node) }, (_, c) => {
      const items = this.choiceItems[c];
      const consumed = items === left ? -1 : 31 - Math.clz32(left & ~items);
      return { move: this.choiceMove[c], items, hold: this.choiceHold[c], phase: this.choicePhase[c], consumed };
    });
  }

  /** Fill `out` with every intent that produces this outcome from an expanded node. */
  private intentsFor(node: number, { move, items, hold, phase, consumed }: Choice, out: Uint32Array) {
    const { arena, n } = this.engine;
    const tile = this.tileOf(node);
    const cover = this.cover.data[node];
    const before = this.holdOf(node);
    const held = before === 0 ? -1 : (before - 1) % n;
    const add = (intent: number) => (out[intent >> 5] |= 1 << (intent & 31));
    out.fill(0);
    if (consumed >= 0) {
      add(arena.count + n + consumed);
      return;
    }
    const idle = phase === this.nextPhase(this.phaseOf(node), -1);
    if (idle && cover === NOT_COVERED && hold === (items ? held + 1 : 0)) out.set(this.masksFrom(tile)[move]);
    for (let i = 0; i < n; i++) {
      if (cover !== NOT_COVERED && cover !== i) continue;
      if (hold !== (items ? i + 1 : 0) || this.chase(node, i) !== move) continue;
      if (phase === this.attackPhase(node, i, move)) add(arena.count + i);
    }
    if (!idle || (cover !== NOT_COVERED && cover !== held)) return;
    if (hold === held + 1) {
      for (let j = 0; j < this.items.length; j++) {
        if ((items & (1 << j)) === 0 || this.items[j] === tile) continue;
        if (arena.moveOf[tile * arena.count + this.items[j]] === move) add(arena.count + n + j);
      }
    }
    if (before > n && move === arena.moveOf[tile * arena.count + tile] && hold === this.idleHold(held, items, cover)) {
      add(this.idleIntent);
    }
  }

  private compare(a: Finish, b: Finish): number {
    for (const criterion of this.order) if (a[criterion] !== b[criterion]) return a[criterion] - b[criterion];
    return 0;
  }

  /** Recover the clicks behind a finish by walking its predecessors. */
  actionsFor(finish: Finish): Action[] {
    const { arena, n } = this.engine;
    const actions: Action[] = [];
    let edge: Edge = finish;
    let intent = this.pickIntent(finish.intents, finish.label);
    let clicked = finish.clicks > finish.label.clicks;
    const scratch = new Uint32Array(this.words);
    const has = (set: Uint32Array, id: number) => (set[id >> 5] & (1 << (id & 31))) !== 0;
    for (;;) {
      if (!clicked) actions.push(null);
      else if (intent < arena.count) actions.push({ type: "walk", to: arena.point(intent) });
      else if (intent < arena.count + n) actions.push({ type: "attack", mob: intent - arena.count });
      else actions.push({ type: "take", item: intent - arena.count - n });
      const current = edge.label;
      if (current.predecessors.length === 0) return actions.reverse();
      // A fresh click frees us to have held any intent before it.
      if (clicked) intent = this.pickIntent(current.intents, current);
      const via = current.predecessors.find((candidate) => {
        const { label: from, consumed, hold } = candidate;
        const before = consumed < 0 ? intent : arena.count + n + consumed;
        if (consumed >= 0 && intent !== (hold === 0 ? this.tileOf(from.node) : this.idleIntent)) return false;
        this.intentsFor(from.node, candidate, scratch);
        if (!has(scratch, before)) return false;
        if (from.clicks === current.clicks) return has(from.intents, before);
        const cost = has(this.shiftIntents(from.node), before) ? 2 : 1;
        return before !== this.idleIntent && from.clicks + cost === current.clicks;
      });
      if (!via) throw new Error("Solver invariant broken: label has no matching predecessor");
      if (via.consumed >= 0) intent = arena.count + n + via.consumed;
      clicked = via.label.clicks < current.clicks;
      edge = via;
    }
  }

  /**
   * Choose item tiles that give the quickest solution. First pretend there is an
   * item wherever one is needed; the states on those solutions are the only ones
   * worth visiting with real items. Tiles that steer the player identically from
   * every place they could be under an NPC are interchangeable for timing. Of those,
   * use one that NPCs stay off, since clicking an item under an NPC costs more.
   */
  runWithFreeItems(count: number, maxTicks: number): { finish: Finish; items: number[] } | null {
    const { arena } = this.engine;
    const bound = this.startBound;
    for (let horizon = bound; horizon <= maxTicks; horizon++) {
      this.setItems([]);
      this.itemsAnywhere = true;
      const relaxed = this.reach(horizon, undefined, true);
      this.itemsAnywhere = false;
      if (!relaxed) continue;
      const within = relaxed.map((layer) => new Set(layer.map((node) => this.positionKey(node))));
      const under = new Set<number>();
      for (const layer of relaxed.slice(0, -1)) {
        for (const node of layer) if (this.cover.data[node] !== NOT_COVERED) under.add(this.tileOf(node));
      }
      // How many positions have an NPC on a tile, where clicking an item would cost more.
      const covered = new Uint32Array(arena.count);
      const mobStates = new Set<number>();
      for (const layer of relaxed) for (const node of layer) mobStates.add(this.mobStateOf(node));
      if (this.problem.npcClickCost !== 1) {
        mobStates.forEach((mobState) => {
          const base = mobState * this.engine.n;
          for (let tile = 0; tile < arena.count; tile++) {
            if (this.engine.coveredBy(this.mobStates.rows.data, base, tile) !== NOT_COVERED) covered[tile]++;
          }
        });
      }
      const classes = new Map<string, number>();
      const reachOf = (tile: number) => Math.min(...Array.from(under, (from) => arena.dist[from * arena.count + tile]));
      const tiles = Array.from({ length: arena.count }, (_, tile) => tile);
      if (under.size) tiles.sort((a, b) => covered[a] - covered[b] || reachOf(a) - reachOf(b));
      for (const tile of tiles) {
        const signature = Array.from(under, (from) => (from === tile ? "x" : arena.moveOf[from * arena.count + tile]));
        const key = signature.join();
        if (!classes.has(key)) classes.set(key, tile);
      }
      const candidates = Array.from(classes.values());

      let best: { finish: Finish; items: number[] } | null = null;
      const place = (chosen: number[], from: number) => {
        if (chosen.length === count) {
          this.setItems(chosen);
          const layers = this.reach(horizon, within, true);
          const finish = layers && this.label(horizon, horizon, Infinity, layers);
          if (finish && (!best || this.compare(finish, best.finish) < 0)) {
            best = { finish, items: chosen };
            this.incumbent = best;
          }
          return;
        }
        for (let c = from; c < candidates.length; c++) place([...chosen, candidates[c]], c);
      };
      place([], 0);
      if (best) return best;
    }
    return null;
  }
  incumbent: { finish: Finish; items: number[] } | null = null;

  /** Prefer clicking a nearby tile, and a tile over an NPC. */
  private pickIntent(intents: Uint32Array, label: Label): number {
    const { arena } = this.engine;
    const tile = this.tileOf(label.node);
    let best = -1;
    let bestRank = Infinity;
    for (let id = 0; id <= this.idleIntent; id++) {
      if ((intents[id >> 5] & (1 << (id & 31))) === 0) continue;
      const rank = id < arena.count ? arena.rank[tile * arena.count + id] : 0xffff;
      if (rank < bestRank) {
        best = id;
        bestRank = rank;
      }
    }
    return best;
  }
}

function intersect(a: Uint32Array, b: Uint32Array): Uint32Array | null {
  const result = new Uint32Array(a.length);
  let any = 0;
  for (let w = 0; w < a.length; w++) any |= result[w] = a[w] & b[w];
  return any === 0 ? null : result;
}

/**
 * Play actions through the plain simulation. Throws if they are not legal. `wander`
 * fixes the random steps of NPCs the player is under, per tick and NPC.
 */
export function replay(problem: Problem, actions: Action[], wander: number[][] = []): Solution {
  const simulation = new Simulation(
    problem.mobs,
    problem.player,
    problem.playerRange,
    problem.items,
    problem.attackEvery,
  );
  const steps = actions.map((action, t) => {
    // What is under an NPC depends on where it stands when you click.
    const target = action?.type === "walk" ? action.to : action?.type === "take" ? problem.items?.[action.item] : null;
    const shift = !!target && simulation.isUnderNpc(target);
    return {
      action,
      ...(shift && { shift }),
      ...(wander[t] && { wander: wander[t] }),
      ...simulation.step(action, wander[t]),
    };
  });
  return {
    ticks: steps.length,
    clicks: steps.reduce((sum, { action, shift }) => sum + (shift ? problem.npcClickCost ?? 2 : action ? 1 : 0), 0),
    items: problem.items ?? [],
    steps,
  };
}

/** Whether the player attacked within `speed` ticks of the start and exactly that often afterwards. */
export function losesNoTicks({ steps }: Solution, speed: number): boolean {
  let due = speed;
  let first = true;
  for (let tick = 1; tick <= steps.length; tick++) {
    const hit = steps[tick - 1].hit >= 0;
    if (hit ? !first && tick !== due : tick === due) return false;
    if (!hit) continue;
    first = false;
    due = tick + speed;
  }
  return true;
}

/** Ticks on which a minotaur was ready but could not attack the player, once another NPC had been hit. */
export function healTicks(problem: Problem, { steps }: Solution): number[] {
  const isMinotaur = problem.mobs.map((mob) => mob.kind === "minotaur");
  const wounded = steps.findIndex((step) => step.hit >= 0 && !isMinotaur[step.hit]);
  if (wounded < 0) return [];
  return steps
    .map((_, t) => t + 1)
    .filter((tick) => tick > wounded + 1 && steps[tick - 1].mobs.some((mob, i) => isMinotaur[i] && mob.delay === 0));
}

export function solve(problem: Problem): SolveResult {
  const startedAt = Date.now();
  if (problem.noHeal && !problem.goal.keepsAttacking) {
    // Healing takes extra state to track. If the best solution without the rule obeys it anyway, that is the answer.
    const relaxed = solve({ ...problem, noHeal: undefined, timeLimitMs: (problem.timeLimitMs ?? 30_000) / 2 });
    if (relaxed.status === "infeasible") return relaxed;
    const { status, solution } = relaxed;
    if (status === "optimal" && solution && healTicks(problem, solution).length === 0) return relaxed;
  }
  const order = [...(problem.minimise ?? []), ...DEFAULT_ORDER].filter((c, i, all) => all.indexOf(c) === i);
  const search = new Search(problem, order, startedAt);
  let items = problem.items ?? [];
  if (problem.freeItems && (order[0] !== "ticks" || problem.maxClicks !== undefined || items.length)) {
    throw new Error("freeItems can only be combined with minimising ticks first, without a click cap or fixed items");
  }
  search.setItems(items.map((item) => search.engine.arena.tile(item)));
  const maxTicks = problem.maxTicks ?? 30;
  const maxClicks = problem.maxClicks ?? Infinity;

  let best: Finish | null = null;
  let status: SolveResult["status"] = problem.direct ? "direct" : "optimal";
  const finished = (): SolveResult => {
    const solution = best ? replay({ ...problem, items }, search.actionsFor(best)) : null;
    if (best && solution) {
      for (const criterion of order) {
        if (solution[criterion] !== best[criterion]) throw new Error(`Solver invariant broken: ${criterion} mismatch`);
      }
      if (problem.attackEvery && !losesNoTicks(solution, problem.attackEvery)) {
        throw new Error("Solver invariant broken: missed an attack");
      }
      if (problem.noHeal && !problem.noHeal.near && healTicks(problem, solution).length) {
        throw new Error("Solver invariant broken: a minotaur healed");
      }
    }
    const { nodeCount: nodes, mobStateCount: mobStates, expansions } = search;
    return { status, solution, stats: { ms: Date.now() - startedAt, nodes, mobStates, expansions } };
  };

  if (search.isSolvedAtStart()) {
    const { nodeCount: nodes, mobStateCount: mobStates, expansions } = search;
    const stats = { ms: Date.now() - startedAt, nodes, mobStates, expansions };
    return { status, solution: { ticks: 0, clicks: 0, items, steps: [] }, stats };
  }
  try {
    if (problem.freeItems) {
      const placed = search.runWithFreeItems(problem.freeItems, maxTicks);
      if (!placed) status = problem.direct ? "direct" : "infeasible";
      else {
        best = placed.finish;
        items = placed.items.map((tile) => search.engine.arena.point(tile));
        search.setItems(placed.items);
      }
      return finished();
    }
    best = search.run(maxTicks, maxClicks);
    if (!best) {
      status = problem.direct ? "direct" : "infeasible";
      return finished();
    }
    // Clicks first: raise the click cap from zero until it is feasible.
    if (order[0] === "clicks") {
      for (let cap = 0; cap < best.clicks; cap++) {
        const found = search.run(maxTicks, cap);
        if (!found) continue;
        best = found;
        break;
      }
    }
  } catch (error) {
    if (!(error as LimitReached).limit) throw error;
    status = "limit";
    if (problem.freeItems && search.incumbent) {
      best = search.incumbent.finish;
      items = search.incumbent.items.map((tile) => search.engine.arena.point(tile));
      search.setItems(search.incumbent.items);
    }
  }
  return finished();
}
