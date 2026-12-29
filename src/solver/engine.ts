import { Arena, getArena, GRID, gridIndex } from "./arena";
import type { Point } from "./arena";

/**
 * Colosseum tick logic with no rendering, objects or randomness.
 *
 * Server order within a tick is: click, NPC timers, NPC movement, NPC attacks,
 * player movement. NPCs therefore react to where the player stood at the end of
 * the previous tick, which makes the NPC half of a tick a pure function of
 * (NPC state, player tile). The search relies on that.
 *
 * Standing under an NPC makes it wander randomly, unless it is the last NPC the
 * player attacked and the player is still busy, either attacking or on the way to
 * a ground item: that one does not enter its movement cycle at all. A walk click or
 * finishing a pickup ends that, but the NPC is still remembered, so clicking
 * another item holds it again. With a full inventory a pickup fails and the item
 * stays, so clicking it every tick keeps holding.
 */
export type MobKind = "shaman" | "javelin" | "jaguar" | "manticore" | "minotaur" | "shockwave";

export const MOB_STATS: Record<MobKind, { size: number; range: number; speed: number }> = {
  shaman: { size: 1, range: 10, speed: 5 },
  javelin: { size: 3, range: 15, speed: 5 },
  jaguar: { size: 2, range: 1, speed: 5 },
  manticore: { size: 3, range: 15, speed: 10 },
  minotaur: { size: 3, range: 1, speed: 5 },
  shockwave: { size: 3, range: 15, speed: 5 },
};

export type MobSpec = Point & {
  kind: MobKind;
  /** Ticks until this NPC may attack. */
  delay?: number;
  /** Manticores only: orbs are already charged. */
  charged?: boolean;
  /** NPC spawned this tick: it takes one step even with line of sight. */
  spawning?: boolean;
};

/*
 * One NPC packs into an int32:
 *   bits 0-9 tile id, 10-13 attack delay, 14 charged, 15 spawning, 16-24 clip holes
 *
 * Clip holes are footprint tiles whose collision flag is missing. A player
 * walking through an NPC erases flags, and the NPC only restores them when it
 * next tries to move. Other NPCs can step into the gap, which is how they stack.
 */
export const TILE_MASK = 0x3ff;
const DELAY_SHIFT = 10;
const CHARGED = 1 << 14;
const SPAWNING = 1 << 15;
const HOLE_SHIFT = 16;

export const mobTile = (mob: number) => mob & TILE_MASK;
export const mobDelay = (mob: number) => (mob >> DELAY_SHIFT) & 15;
export const mobCharged = (mob: number) => (mob & CHARGED) !== 0;

export const NOT_COVERED = -1;
export const MULTIPLE = -2;

export const HELD = -1;
/** East, west, south, north: equally likely steps for an NPC the player is under. */
export const WANDER = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

export class Engine {
  readonly arena: Arena = getArena();
  readonly n: number;
  private readonly size: Uint8Array;
  private readonly range: Uint8Array;
  private readonly speed: Uint8Array;
  private readonly isManticore: Uint8Array;
  private readonly tracked: Uint8Array;
  private readonly los: Uint8Array[];
  private readonly playerLos: Uint8Array;
  private readonly flags = new Uint8Array(GRID * GRID);
  /**
   * Which way an NPC steps while the player is under it without holding it: an
   * index into WANDER. The game picks one at random; HELD (the default) keeps it
   * in place, as a red-x does.
   */
  readonly wander: Int8Array;

  constructor(
    readonly kinds: MobKind[],
    readonly playerRange = 1,
    /** NPC attack timers never affect movement, so the search leaves out those it does not need. */
    private readonly tracksAttacks: (kind: MobKind) => boolean = () => true,
  ) {
    this.tracked = Uint8Array.from(kinds, (kind) => (tracksAttacks(kind) ? 1 : 0));
    this.n = kinds.length;
    this.wander = new Int8Array(kinds.length).fill(HELD);
    this.size = Uint8Array.from(kinds, (kind) => MOB_STATS[kind].size);
    this.range = Uint8Array.from(kinds, (kind) => MOB_STATS[kind].range);
    this.speed = Uint8Array.from(kinds, (kind) => MOB_STATS[kind].speed);
    this.isManticore = Uint8Array.from(kinds, (kind) => (kind === "manticore" ? 1 : 0));
    this.los = kinds.map((_, i) => this.arena.losTable(this.size[i], this.range[i], true));
    this.playerLos = this.arena.losTable(1, playerRange, false);
  }

  encode(specs: MobSpec[]): Int32Array {
    return Int32Array.from(specs, (spec) => {
      const { size } = MOB_STATS[spec.kind];
      for (let i = 0; i < size * size; i++) {
        this.arena.tile({ x: spec.x + (i % size), y: spec.y - Math.floor(i / size) });
      }
      const delay = Math.max(0, Math.min(15, spec.delay ?? 0));
      // An uncharged manticore's delay is overwritten the moment it sees the player.
      const tracked = this.tracksAttacks(spec.kind);
      const charged = tracked && spec.kind === "manticore" && !!spec.charged;
      const usefulDelay = !tracked || (spec.kind === "manticore" && !charged) ? 0 : delay;
      return (
        this.arena.tile(spec) | (usefulDelay << DELAY_SHIFT) | (charged ? CHARGED : 0) | (spec.spawning ? SPAWNING : 0)
      );
    });
  }

  hasLos(i: number, tile: number, player: number): boolean {
    const index = tile * this.arena.count + player;
    const known = this.los[i][index];
    if (known !== 0) return known === 2;
    const result = this.arena.computeLos(tile, player, this.size[i], this.range[i], true);
    this.los[i][index] = result ? 2 : 1;
    return result;
  }

  /** Whether `tile` lies within NPC i's footprint. */
  covers(i: number, mob: number, tile: number): boolean {
    const { x, y } = this.arena;
    const anchor = mob & TILE_MASK;
    const dx = x[tile] - x[anchor];
    const dy = y[anchor] - y[tile];
    const s = this.size[i];
    return dx >= 0 && dx < s && dy >= 0 && dy < s;
  }

  /** Number of tiles shared by the footprints of two NPCs. */
  overlap(i: number, a: number, j: number, b: number): number {
    const { x, y } = this.arena;
    const width = Math.min(x[a] + this.size[i], x[b] + this.size[j]) - Math.max(x[a], x[b]);
    const height = Math.min(y[a], y[b]) - Math.max(y[a] - this.size[i], y[b] - this.size[j]);
    return Math.max(0, width) * Math.max(0, height);
  }

  /** The NPC the player stands under: NOT_COVERED, MULTIPLE, or its index. */
  coveredBy(mobs: Int32Array, from: number, player: number): number {
    let found = NOT_COVERED;
    for (let i = 0; i < this.n; i++) {
      if (this.covers(i, mobs[from + i], player)) found = found === NOT_COVERED ? i : MULTIPLE;
    }
    return found;
  }

  /**
   * Advance all NPCs by one tick and return the number of attacks fired. NPCs
   * the player stands under are held in place; the caller must make sure the
   * player is red-x'ing them, as they would move randomly otherwise.
   */
  stepMobs(src: Int32Array, from: number, player: number, dst: Int32Array): number {
    const { n, flags } = this;
    const playerGrid = gridIndex(this.arena.x[player], this.arena.y[player]);
    const clipping = n > 1;
    if (clipping) for (let i = 0; i < n; i++) this.paint(i, src[from + i], src[from + i] >> HOLE_SHIFT);
    flags[playerGrid] = 1;

    for (let i = 0; i < n; i++) {
      const mob = src[from + i];
      const delay = (mob >> DELAY_SHIFT) & 15;
      let next = delay > 0 ? mob - (1 << DELAY_SHIFT) : mob;
      const canSee = (mob & SPAWNING) === 0 && this.hasLos(i, mob & TILE_MASK, player);
      if (!canSee) {
        const tile = mob & TILE_MASK;
        if (!this.covers(i, mob, player)) next = (next & ~TILE_MASK) | this.moveTowards(i, tile, player);
        else if (this.wander[i] !== HELD) {
          const [dx, dy] = WANDER[this.wander[i]];
          next = (next & ~TILE_MASK) | this.moveMob(i, tile, dx, dy);
        }
      }
      dst[i] = next;
    }

    if (clipping) {
      for (let i = 0; i < n; i++) dst[i] = (dst[i] & 0xffff) | (this.readHoles(i, dst[i], playerGrid) << HOLE_SHIFT);
      for (let i = 0; i < n; i++) {
        this.fill(i, src[from + i] & TILE_MASK, 0);
        this.fill(i, dst[i] & TILE_MASK, 0);
      }
    }
    flags[playerGrid] = 0;

    let attacks = 0;
    for (let i = 0; i < n; i++) {
      const mob = dst[i];
      if ((mob & SPAWNING) !== 0) {
        dst[i] = mob & ~SPAWNING;
        continue;
      }
      if (this.tracked[i] === 0) continue;
      if (((mob >> DELAY_SHIFT) & 15) !== 0 && (this.isManticore[i] === 0 || (mob & CHARGED) !== 0)) continue;
      if (!this.hasLos(i, mob & TILE_MASK, player)) continue;
      const reset = (mob & ~(15 << DELAY_SHIFT)) | (this.speed[i] << DELAY_SHIFT);
      if (this.isManticore[i] === 0) {
        dst[i] = reset;
        attacks++;
      } else if ((mob & CHARGED) === 0) {
        // First sight of the player starts the charge instead of attacking.
        dst[i] = reset | CHARGED;
      } else {
        dst[i] = reset;
        attacks++;
        // Other manticores that were ready to fire are pushed back five ticks.
        for (let j = 0; j < n; j++) {
          if (
            j !== i &&
            this.isManticore[j] !== 0 &&
            (dst[j] & CHARGED) !== 0 &&
            ((dst[j] >> DELAY_SHIFT) & 15) === 0
          ) {
            dst[j] |= 5 << DELAY_SHIFT;
          }
        }
      }
    }
    return attacks;
  }

  /** Visit the footprint tiles of NPC i that still block other NPCs. */
  forEachClippedTile(i: number, mob: number, visit: (tile: number) => void) {
    const { x, y, idAt } = this.arena;
    const s = this.size[i];
    const base = gridIndex(x[mob & TILE_MASK], y[mob & TILE_MASK]);
    for (let b = 0; b < s * s; b++) {
      if (((mob >> (HOLE_SHIFT + b)) & 1) === 0) visit(idAt[base - Math.floor(b / s) * GRID + (b % s)]);
    }
  }

  clips(i: number, mob: number, tile: number): boolean {
    let found = false;
    this.forEachClippedTile(i, mob, (clipped) => (found = found || clipped === tile));
    return found;
  }

  /** Erase clip flags under a tile the player walked over. Returns whether anything changed. */
  punch(mobs: Int32Array, tile: number): boolean {
    if (this.n < 2) return false;
    const { x, y } = this.arena;
    let changed = false;
    for (let i = 0; i < this.n; i++) {
      if (!this.covers(i, mobs[i], tile)) continue;
      const anchor = mobs[i] & TILE_MASK;
      const bit = x[tile] - x[anchor] + this.size[i] * (y[anchor] - y[tile]);
      const next = mobs[i] | (1 << (HOLE_SHIFT + bit));
      if (next !== mobs[i]) changed = true;
      mobs[i] = next;
    }
    return changed;
  }

  /** Index into arena.moves[player] taken this tick by a player attacking NPC i. */
  chase(i: number, mob: number, player: number): number {
    const { x, y, count, moveOf, rank, idAt } = this.arena;
    const row = player * count;
    const anchor = mob & TILE_MASK;
    const s = this.size[i];
    if (this.canHit(i, mob, player)) return moveOf[row + player];
    let best = -1;
    let bestRank = 0xffff;
    for (let k = 0; k < s; k++) {
      for (let side = 0; side < 4; side++) {
        const tx = side === 0 ? x[anchor] - 1 : side === 1 ? x[anchor] + s : x[anchor] + k;
        const ty = side === 2 ? y[anchor] + 1 : side === 3 ? y[anchor] - s : y[anchor] - k;
        const id = idAt[gridIndex(tx, ty)];
        if (id >= 0 && rank[row + id] < bestRank) {
          best = id;
          bestRank = rank[row + id];
        }
      }
    }
    return moveOf[row + (best < 0 ? player : best)];
  }

  /** Whether a player on this tile is in range to attack NPC i. Never true underneath it. */
  canHit(i: number, mob: number, player: number): boolean {
    if (this.covers(i, mob, player)) return false;
    const { x, y, idAt } = this.arena;
    const anchor = mob & TILE_MASK;
    const s = this.size[i];
    const near = gridIndex(
      Math.max(x[anchor], Math.min(x[anchor] + s - 1, x[player])),
      Math.max(y[anchor] - s + 1, Math.min(y[anchor], y[player])),
    );
    return this.playerHasLos(player, idAt[near]);
  }

  private playerHasLos(player: number, target: number): boolean {
    const index = player * this.arena.count + target;
    if (this.playerLos[index] === 0) {
      this.playerLos[index] = this.arena.computeLos(player, target, 1, this.playerRange, false) ? 2 : 1;
    }
    return this.playerLos[index] === 2;
  }

  private moveTowards(i: number, tile: number, player: number): number {
    const { arena } = this;
    const s = this.size[i];
    const x = arena.x[tile];
    const y = arena.y[tile];
    const px = arena.x[player];
    const py = arena.y[player];
    const dx = Math.sign(px - x);
    let dy = Math.sign(py - y);
    // Never step diagonally onto the player: this is what allows corner safespots.
    if (px >= x + dx && px < x + dx + s && py <= y + dy && py > y + dy - s) dy = 0;
    return this.moveMob(i, tile, dx, dy);
  }

  /** Port of Mob.movementStep. Moves the NPC's clip flags and returns its new tile. */
  private moveMob(i: number, tile: number, dx: number, dy: number): number {
    const { arena } = this;
    const s = this.size[i];
    const x = arena.x[tile];
    const y = arena.y[tile];
    this.fill(i, tile, 0);
    let nx = x;
    let ny = y;
    if (dx !== 0 && dy !== 0 && (s > 1 ? this.isClear(x + dx, y + dy, s, s) : this.isClearDiagonal(x, y, dx, dy))) {
      nx = x + dx;
      ny = y + dy;
    } else if (dx !== 0 && this.isClear(dx > 0 ? x + s : x - 1, y, 1, s)) {
      nx = x + dx;
    } else if (dy !== 0 && this.isClear(x, dy > 0 ? y + 1 : y - s, s, 1)) {
      ny = y + dy;
    }
    const next = arena.idAt[gridIndex(nx, ny)];
    this.fill(i, next, 1);
    return next;
  }

  private isClearDiagonal(x: number, y: number, dx: number, dy: number) {
    return this.isClear(x + dx, y, 1, 1) && this.isClear(x, y + dy, 1, 1) && this.isClear(x + dx, y + dy, 1, 1);
  }

  /** Whether a w*h rectangle anchored south-west at (x, y) is free of terrain and clip flags. */
  private isClear(x: number, y: number, w: number, h: number): boolean {
    const { flags } = this;
    const { blocked } = this.arena;
    for (let j = 0; j < h; j++) {
      for (let g = gridIndex(x, y - j), end = g + w; g < end; g++) if ((blocked[g] | flags[g]) !== 0) return false;
    }
    return true;
  }

  private fill(i: number, tile: number, value: number) {
    const s = this.size[i];
    const base = gridIndex(this.arena.x[tile], this.arena.y[tile]);
    for (let j = 0; j < s; j++) for (let k = 0; k < s; k++) this.flags[base - j * GRID + k] = value;
  }

  private paint(i: number, mob: number, holes: number) {
    const s = this.size[i];
    const tile = mob & TILE_MASK;
    const base = gridIndex(this.arena.x[tile], this.arena.y[tile]);
    for (let b = 0; b < s * s; b++) {
      if (((holes >> b) & 1) === 0) this.flags[base - Math.floor(b / s) * GRID + (b % s)] = 1;
    }
  }

  private readHoles(i: number, mob: number, playerGrid: number): number {
    const s = this.size[i];
    const tile = mob & TILE_MASK;
    const base = gridIndex(this.arena.x[tile], this.arena.y[tile]);
    let holes = 0;
    for (let b = 0; b < s * s; b++) {
      const g = base - Math.floor(b / s) * GRID + (b % s);
      // The player's own flag is erased with them when they step away.
      if (this.flags[g] === 0 || g === playerGrid) holes |= 1 << b;
    }
    return holes;
  }
}

export type Action =
  | { type: "walk"; to: Point }
  | { type: "attack"; mob: number }
  | { type: "take"; item: number }
  | null;

export type Snapshot = {
  player: Point;
  mobs: (Point & { delay: number; charged: boolean; los: boolean })[];
  attacks: number;
  /** NPC the player attacked this tick, or -1. */
  hit: number;
};

/** Straightforward one-state wrapper around the engine, for replays and tests. */
export class Simulation {
  readonly engine: Engine;
  mobs: Int32Array;
  player: number;
  /** Last NPC attacked, whether the player still is attacking it, and the item being run to. */
  private held = -1;
  private chasing = false;
  private seeking = -1;
  /** Whether the last NPC attacked was being held on the last tick, if the player was under it. */
  redXActive = false;
  private cooldown = 0;
  private readonly items: number[];
  /** Tile the player ran over on the last tick without stopping, or -1. */
  passedThrough = -1;
  private destination: number;
  private scratch: Int32Array;

  constructor(
    specs: MobSpec[],
    player: Point,
    playerRange = 1,
    items: Point[] = [],
    private readonly weaponSpeed = 5,
    /** Items are never picked up. */
    private readonly fullInventory = false,
  ) {
    this.engine = new Engine(
      specs.map((spec) => spec.kind),
      playerRange,
    );
    this.mobs = this.engine.encode(specs);
    this.scratch = new Int32Array(this.mobs.length);
    this.player = this.destination = this.engine.arena.tile(player);
    this.items = items.map((item) => this.engine.arena.tile(item));
  }

  /**
   * Play one tick. Being under an NPC that is not held throws, since it steps at
   * random, unless `wander` says which way (an index into WANDER) each NPC would go.
   */
  step(action: Action, wander?: number[]): Snapshot {
    const { engine } = this;
    const { arena } = engine;
    if (action) {
      this.seeking = -1;
      this.chasing = action.type === "attack";
    }
    if (action?.type === "walk") {
      this.destination = arena.tile(action.to);
    } else if (action?.type === "attack") {
      this.held = action.mob;
    } else if (action?.type === "take") {
      if (!(this.items[action.item] >= 0)) throw new Error("No such item");
      this.seeking = action.item;
    }

    this.redXActive = this.chasing || this.seeking >= 0;
    const covered = engine.coveredBy(this.mobs, 0, this.player);
    engine.wander.fill(HELD);
    if (wander) wander.forEach((way, i) => (engine.wander[i] = this.redXActive && i === this.held ? HELD : way));
    else if (covered !== NOT_COVERED && !(this.redXActive && covered === this.held)) {
      throw new Error("Player is under an NPC that will move randomly");
    }
    const attacks = engine.stepMobs(this.mobs, 0, this.player, this.scratch);
    [this.mobs, this.scratch] = [this.scratch, this.mobs];

    if (this.seeking >= 0) {
      this.destination = this.items[this.seeking];
      if (this.destination === this.player) {
        // Picked up at the start of the player's turn, the tick after arriving.
        if (!this.fullInventory) this.items[this.seeking] = -1;
        this.seeking = -1;
      }
    }
    const index = this.chasing
      ? engine.chase(this.held, this.mobs[this.held], this.player)
      : arena.moveOf[this.player * arena.count + this.destination];
    if (this.chasing) this.destination = this.player;
    const { mid, to } = arena.moves[this.player][index];
    this.passedThrough = mid;
    if (to !== this.player) {
      if (mid >= 0) engine.punch(this.mobs, mid);
      engine.punch(this.mobs, to);
      this.player = to;
    }
    // The player attacks after moving, so arriving in range is enough.
    if (this.cooldown > 0) this.cooldown--;
    const hits = this.chasing && this.cooldown === 0 && engine.canHit(this.held, this.mobs[this.held], this.player);
    if (hits) this.cooldown = this.weaponSpeed;
    return this.snapshot(attacks, hits ? this.held : -1);
  }

  /** NPC tiles whose clip flags the player has erased. */
  clearedTiles(): Point[] {
    const { arena, kinds } = this.engine;
    const cleared: Point[] = [];
    for (let id = 0; id < arena.count; id++) {
      const point = arena.point(id);
      const over = kinds.map((_, i) => i).filter((i) => this.engine.covers(i, this.mobs[i], id));
      if (over.length && !over.some((i) => this.engine.clips(i, this.mobs[i], id))) cleared.push(point);
    }
    return cleared;
  }

  isUnderNpc(point: Point): boolean {
    return this.engine.coveredBy(this.mobs, 0, this.engine.arena.tile(point)) !== NOT_COVERED;
  }

  itemsLeft(): Point[] {
    return this.items.filter((item) => item >= 0).map((item) => this.engine.arena.point(item));
  }

  snapshot(attacks = 0, hit = -1): Snapshot {
    return {
      player: this.engine.arena.point(this.player),
      mobs: Array.from(this.mobs, (mob, i) => ({
        ...this.engine.arena.point(mobTile(mob)),
        delay: mobDelay(mob),
        charged: mobCharged(mob),
        los: this.engine.hasLos(i, mobTile(mob), this.player),
      })),
      attacks,
      hit,
    };
  }
}
