import "../../../test/setupFiles";

import { DelayedAction, Manticore, Mob, Player, Random, Settings, Viewport, World } from "osrs-sdk";

import type { LosWaveImport } from "../../content/colosseum/js/LosWaveUrl";
import { WavesRegion } from "../../content/colosseum/js/WavesRegion";
import type { Point } from "../arena";
import { WANDER } from "../engine";
import type { Action, MobKind, Snapshot } from "../engine";

const TYPE_BY_KIND: Record<MobKind, number> = {
  shaman: 1,
  javelin: 2,
  jaguar: 3,
  manticore: 4,
  minotaur: 5,
  shockwave: 6,
};

/** Tiles the trainer blocks that are floor, and walls behind them that it has no blocker for. */
const OUTDATED_WALLS: Point[] = [
  { x: 15, y: 12 },
  { x: 14, y: 13 },
  { x: 39, y: 13 },
  { x: 14, y: 38 },
  { x: 39, y: 38 },
];
const NEWLY_EXPOSED_WALLS: Point[] = [
  { x: 15, y: 11 },
  { x: 14, y: 12 },
];

/** Drives the real trainer region headlessly, exposing the same view as the solver's Simulation. */
export class TrainerHarness {
  readonly region: WavesRegion;
  readonly player: Player;
  readonly mobs: Mob[];
  private readonly world = new World();
  private attacks = 0;
  private hit = -1;

  constructor(
    mobs: { x: number; y: number; kind: MobKind; charged?: boolean }[],
    player: { x: number; y: number },
    spawning: boolean,
  ) {
    Settings.inputDelay = 0;
    DelayedAction.reset();
    Viewport.viewport = { tick: jest.fn() } as unknown as Viewport;
    this.region = new WavesRegion();
    this.region.world = this.world;
    this.world.addRegion(this.region);
    this.player = this.region.initialiseRegion().player;
    this.useCurrentWalls();
    this.player.setLocation(player);
    this.player.destinationLocation = { ...player };

    const imported: LosWaveImport = {
      mobs: mobs.map(({ x, y, kind, charged }) => ({
        x: x - 10,
        y: y - 9,
        type: TYPE_BY_KIND[kind],
        extra: charged ? "r" : null,
      })),
      player: null,
      fromWaveStart: spawning,
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (this.region as any).spawnLosWave(this.player, imported);
    this.region.newMobs = this.region.newMobs.slice(0, mobs.length); // drop the warband
    this.mobs = [...this.region.newMobs];
    // A scythe-speed melee weapon that does no damage. The trainer still decides when it swings.
    Object.defineProperty(this.player, "attackSpeed", { value: 5 });
    this.player.attack = () => true;
    const didHit = this.player.didAttack.bind(this.player);
    this.player.didAttack = () => {
      this.hit = this.mobs.indexOf(this.player.aggro as Mob);
      didHit();
    };
    this.mobs.forEach((mob) => {
      const didAttack = mob.didAttack.bind(mob);
      mob.didAttack = () => {
        this.attacks++;
        didAttack();
      };
    });
  }

  /** The trainer's walls are an older copy of los.colosim.com's, which the solver follows. */
  private useCurrentWalls() {
    const walls = this.region.entities.filter(({ location }) =>
      OUTDATED_WALLS.some(({ x, y }) => x === location.x && y === location.y),
    );
    expect(walls).toHaveLength(OUTDATED_WALLS.length);
    const Wall = walls[0].constructor as new (region: WavesRegion, location: Point) => (typeof walls)[number];
    walls.forEach((wall) => this.region.removeEntity(wall));
    NEWLY_EXPOSED_WALLS.forEach((location) => this.region.addEntity(new Wall(this.region, location)));
  }

  /** Play one tick, optionally loading the dice for the random steps of NPCs the player is under. */
  step(action: Action, wander?: number[]): Snapshot {
    if (!wander) return this.play(action);
    const spies = this.mobs.map((mob, i) => {
      const original = mob.getNextMovementStep.bind(mob);
      const [dx, dy] = WANDER[wander[i]];
      return jest.spyOn(mob, "getNextMovementStep").mockImplementation(() => {
        const rolls = [dx !== 0 ? 0 : 0.9, dx + dy > 0 ? 0 : 0.9];
        const dice = jest.spyOn(Random, "get").mockImplementation(() => rolls.shift() ?? 0);
        const result = original();
        dice.mockRestore();
        return result;
      });
    });
    const result = this.play(action);
    spies.forEach((spy) => spy.mockRestore());
    return result;
  }

  private play(action: Action): Snapshot {
    this.attacks = 0;
    this.hit = -1;
    this.player.currentStats.hitpoint = 1e9;
    if (action?.type === "walk") this.player.moveTo(action.to.x, action.to.y);
    if (action?.type === "attack") this.player.setAggro(this.mobs[action.mob]);
    this.world.globalTickCounter++;
    this.world.tickRegion(this.region);
    return this.snapshot();
  }

  snapshot(): Snapshot {
    return {
      player: { x: this.player.location.x, y: this.player.location.y },
      mobs: this.mobs.map((mob) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const charged = mob instanceof Manticore && !!(mob as any).attackStyles;
        const idle = mob instanceof Manticore && !charged;
        mob.setHasLOS();
        return {
          x: mob.location.x,
          y: mob.location.y,
          delay: idle ? 0 : Math.max(0, mob.attackDelay),
          charged,
          los: mob.hasLOS,
        };
      }),
      attacks: this.attacks,
      hit: this.hit,
    };
  }
}
