/**
 * Static Colosseum terrain, compiled once into flat lookup tables.
 *
 * Coordinates are the trainer's: y grows southwards and NPCs are anchored on
 * their south-west tile. Every walkable tile gets a dense id so that a tile
 * fits in 10 bits and tile-pair tables stay small.
 */
export type Point = { x: number; y: number };

export const GRID = 64;
export const gridIndex = (x: number, y: number) => y * GRID + x;

// The walls of los.colosim.com, reduced to the tiles that border the floor. The trainer has an older
// copy that blocks five more tiles; tests/trainerHarness.ts opens them before comparing the two.
const PILLARS: Point[] = [
  { x: 18, y: 19 },
  { x: 33, y: 19 },
  { x: 18, y: 34 },
  { x: 33, y: 34 },
];
const EDGE_X_BY_Y: [number, number[]][] = [
  [8, [23, 24, 29, 30]],
  [9, [19, 20, 21, 22, 25, 26, 27, 28, 31, 32, 33, 34]],
  [10, [17, 18, 35, 36]],
  [11, [15, 16, 37, 38]],
  [12, [14, 39]],
  [13, [13, 40]],
  [14, [12, 41]],
  [15, [12, 41]],
  [16, [11, 42]],
  [17, [11, 42]],
  [18, [10, 43]],
  [19, [10, 43]],
  [20, [10, 42]],
  [21, [10, 41]],
  [22, [9, 41]],
  [23, [9, 41]],
  [24, [10, 41]],
  [25, [10, 41]],
  [26, [10, 41]],
  [27, [10, 41]],
  [28, [9, 41]],
  [29, [9, 41]],
  [30, [10, 41]],
  [31, [10, 42]],
  [32, [10, 43]],
  [33, [10, 43]],
  [34, [11, 42]],
  [35, [11, 42]],
  [36, [12, 41]],
  [37, [12, 41]],
  [38, [13, 40]],
  [39, [14, 39]],
  [40, [15, 16, 37, 38]],
  [41, [17, 18, 35, 36]],
  [42, [19, 20, 21, 22, 25, 26, 27, 28, 31, 32, 33, 34]],
  [43, [23, 24, 29, 30]],
];

// Expansion order decides which of several shortest paths the player takes.
const DIRECTIONS = [
  [-1, 0],
  [1, 0],
  [0, 1],
  [0, -1],
  [-1, 1],
  [1, 1],
  [-1, -1],
  [1, -1],
];

/** One tick of player movement: the tile passed through (-1 if none) and the tile stopped on. */
export type Move = { mid: number; to: number };

export class Arena {
  readonly blocked = new Uint8Array(GRID * GRID);
  /** Tile id by grid index, or -1. */
  readonly idAt = new Int16Array(GRID * GRID).fill(-1);
  readonly count: number;
  readonly x: Uint8Array;
  readonly y: Uint8Array;
  /** Distinct one-tick moves available from each tile. */
  readonly moves: Move[][] = [];
  /** [from * count + destination] -> index into moves[from]. */
  readonly moveOf: Uint8Array;
  /** [from * count + tile] -> order in which the pathfinder reaches the tile. */
  readonly rank: Uint16Array;
  /** [from * count + tile] -> path length. */
  readonly dist: Uint8Array;

  private readonly losTables = new Map<number, Uint8Array>();

  constructor() {
    for (const { x, y } of PILLARS) {
      for (let i = 0; i < 9; i++) this.blocked[gridIndex(x + (i % 3), y - Math.floor(i / 3))] = 1;
    }
    for (const [y, xs] of EDGE_X_BY_Y) for (const x of xs) this.blocked[gridIndex(x, y)] = 1;

    // Flood fill from the canonical start tile: exactly what the player can reach.
    const open = [gridIndex(17, 24)];
    this.idAt[open[0]] = 0;
    for (let head = 0; head < open.length; head++) {
      for (let d = 0; d < 4; d++) {
        const next = open[head] + DIRECTIONS[d][0] + DIRECTIONS[d][1] * GRID;
        if (this.blocked[next] || this.idAt[next] >= 0) continue;
        this.idAt[next] = open.length;
        open.push(next);
      }
    }
    const n = (this.count = open.length);
    this.x = Uint8Array.from(open, (g) => g % GRID);
    this.y = Uint8Array.from(open, (g) => Math.floor(g / GRID));
    this.moveOf = new Uint8Array(n * n);
    this.rank = new Uint16Array(n * n);
    this.dist = new Uint8Array(n * n).fill(255);
    this.compilePaths(open);
  }

  tile(point: Point): number {
    const inGrid = point.x >= 0 && point.x < GRID && point.y >= 0 && point.y < GRID;
    const id = inGrid ? this.idAt[gridIndex(point.x, point.y)] : -1;
    if (id === undefined || id < 0) throw new Error(`(${point.x}, ${point.y}) is not a walkable arena tile`);
    return id;
  }

  point(id: number): Point {
    return { x: this.x[id], y: this.y[id] };
  }

  /** Breadth-first search from every tile, keeping only each path's first two steps. */
  private compilePaths(open: number[]) {
    const n = this.count;
    const neighbours = new Int16Array(n * 8).fill(-1);
    for (let from = 0; from < n; from++) {
      for (let d = 0; d < 8; d++) {
        const [dx, dy] = DIRECTIONS[d];
        const g = open[from];
        if (d >= 4 && (this.idAt[g + dx] < 0 || this.idAt[g + dy * GRID] < 0)) continue;
        neighbours[from * 8 + d] = this.idAt[g + dx + dy * GRID];
      }
    }
    const queue = new Int16Array(n);
    const step1 = new Int16Array(n);
    const step2 = new Int16Array(n);
    for (let from = 0; from < n; from++) {
      const row = from * n;
      const list: Move[] = [];
      const indexOf = new Map<number, number>();
      let tail = 1;
      queue[0] = from;
      this.dist[row + from] = 0;
      for (let head = 0; head < tail; head++) {
        const at = queue[head];
        const depth = this.dist[row + at];
        this.rank[row + at] = head;
        const mid = depth >= 2 ? step1[at] : -1;
        const to = depth >= 2 ? step2[at] : at;
        const key = (mid + 1) * 1024 + to;
        let index = indexOf.get(key);
        if (index === undefined) {
          index = list.length;
          indexOf.set(key, index);
          list.push({ mid, to });
        }
        this.moveOf[row + at] = index;
        for (let d = 0; d < 8; d++) {
          const next = neighbours[at * 8 + d];
          if (next < 0 || this.dist[row + next] !== 255) continue;
          this.dist[row + next] = depth + 1;
          step1[next] = depth === 0 ? next : step1[at];
          step2[next] = depth === 1 ? next : step2[at];
          queue[tail++] = next;
        }
      }
      this.moves.push(list);
    }
  }

  /**
   * NPC line of sight table, [anchor * count + target]: 0 unknown, 1 no, 2 yes.
   * Also serves the player attacking an NPC tile (size 1 is symmetric enough to
   * share the kernel, but not the ray direction, hence `isNpc`).
   */
  losTable(size: number, range: number, isNpc: boolean): Uint8Array {
    const key = size * 1000 + range * 2 + (isNpc ? 1 : 0);
    let table = this.losTables.get(key);
    if (!table) this.losTables.set(key, (table = new Uint8Array(this.count * this.count)));
    return table;
  }

  computeLos(from: number, to: number, size: number, range: number, isNpc: boolean): boolean {
    return this.lineOfSight(this.x[from], this.y[from], this.x[to], this.y[to], size, range, isNpc);
  }

  /** Port of osrs-sdk LineOfSight.hasLineOfSight for fully-blocking terrain. */
  private lineOfSight(x1: number, y1: number, x2: number, y2: number, s: number, r: number, isNpc: boolean): boolean {
    const dx = x2 - x1;
    const dy = y2 - y1;
    if (dx >= 0 && dx < s && dy <= 0 && dy > -s) return false;
    if (r === 1) {
      return (dx < s && dx >= 0 && (dy === 1 || dy === -s)) || (dy > -s && dy <= 0 && (dx === -1 || dx === s));
    }
    if (isNpc) {
      // NPC rays are traced from the target back to the closest NPC tile.
      const tx = Math.max(x1, Math.min(x1 + s - 1, x2));
      const ty = Math.max(y1 - s + 1, Math.min(y1, y2));
      return this.lineOfSight(x2, y2, tx, ty, 1, r, false);
    }
    const dxAbs = Math.abs(dx);
    const dyAbs = Math.abs(dy);
    if (dxAbs > r || dyAbs > r) return false;

    const alongX = dxAbs > dyAbs;
    const majorDelta = alongX ? dx : dy;
    const minorDelta = alongX ? dy : dx;
    const majorStep = majorDelta > 0 ? 1 : -1;
    const slope = Math.trunc((minorDelta << 16) / Math.abs(majorDelta));
    let major = alongX ? x1 : y1;
    let minor = ((alongX ? y1 : x1) << 16) + 0x8000 - (minorDelta < 0 ? 1 : 0);
    const end = major + majorDelta;
    const solid = (a: number, b: number) => this.blocked[alongX ? gridIndex(a, b) : gridIndex(b, a)] !== 0;
    while (major !== end) {
      major += majorStep;
      const before = minor >>> 16;
      if (solid(major, before)) return false;
      minor += slope;
      const after = minor >>> 16;
      if (after !== before && solid(major, after)) return false;
    }
    return true;
  }
}

let shared: Arena | undefined;
/** The arena never changes, so its tables are built once per process. */
export const getArena = () => shared ?? (shared = new Arena());
