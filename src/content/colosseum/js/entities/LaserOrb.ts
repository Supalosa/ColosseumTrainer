import { COLOSSEUM_ASSETS } from "../../../../assets";
"use strict";

import {
  Entity,
  Region,
  CollisionType,
  LineOfSightMask,
  Viewport,
  Random,
  Projectile,
  Pathing,
  Location,
  GraphicsObject,
  DelayedAction,
} from "osrs-sdk";

import _ from "lodash";

import { LaserOrbModel } from "../rendering/LaserOrbModel";
import { ColosseumConstants } from "../Constants";

export enum Edge {
  NORTH,
  EAST,
  SOUTH,
  WEST,
}

export const ORB_SHOOT_DIRECTIONS = {
  [Edge.NORTH]: { x: 0, y: 1 },
  [Edge.SOUTH]: { x: 0, y: -1 },
  [Edge.EAST]: { x: -1, y: 0 },
  [Edge.WEST]: { x: 1, y: 0 },
};

const EDGE_BOUNDARIES: { [edge in Edge]: [Location, Location] } = {
  [Edge.NORTH]: [
    { x: ColosseumConstants.ARENA_WEST + 2, y: ColosseumConstants.ARENA_NORTH + 1 },
    { x: ColosseumConstants.ARENA_EAST - 2, y: ColosseumConstants.ARENA_NORTH + 1 },
  ],
  [Edge.SOUTH]: [
    { x: ColosseumConstants.ARENA_WEST + 2, y: ColosseumConstants.ARENA_SOUTH - 1 },
    { x: ColosseumConstants.ARENA_EAST - 2, y: ColosseumConstants.ARENA_SOUTH - 1 },
  ],
  [Edge.EAST]: [
    { x: ColosseumConstants.ARENA_EAST - 1, y: ColosseumConstants.ARENA_NORTH + 2 },
    { x: ColosseumConstants.ARENA_EAST - 1, y: ColosseumConstants.ARENA_SOUTH - 2 },
  ],
  [Edge.WEST]: [
    { x: ColosseumConstants.ARENA_WEST + 1, y: ColosseumConstants.ARENA_NORTH + 2 },
    { x: ColosseumConstants.ARENA_WEST + 1, y: ColosseumConstants.ARENA_SOUTH - 2 },
  ],
};

const pickLocation = (edge: Edge): Location => {
  const boundaries = EDGE_BOUNDARIES[edge];
  const x = boundaries[0].x + Math.floor(Math.random() * (boundaries[1].x - boundaries[0].x));
  const y = boundaries[0].y + Math.floor(Math.random() * (boundaries[1].y - boundaries[0].y));
  return { x, y };
};

// Each tile starts three client cycles (60 ms) after the one before it.
const LASER_TILE_DELAY = 3;
// Tiles between the orb and the far wall.
const LASER_LENGTH = {
  vertical: ColosseumConstants.ARENA_SOUTH - ColosseumConstants.ARENA_NORTH - 2,
  horizontal: ColosseumConstants.ARENA_EAST - ColosseumConstants.ARENA_WEST - 2,
};

export const LASER_SPOT_ANIMS: { [edge in Edge]: { charge: number; fire: number } } = {
  // Definitions describe travel direction, opposite to the firing orb's edge.
  [Edge.SOUTH]: {
    charge: COLOSSEUM_ASSETS.spotAnims.laserNorthCharge.id,
    fire: COLOSSEUM_ASSETS.spotAnims.laserNorthFire.id,
  },
  [Edge.WEST]: {
    charge: COLOSSEUM_ASSETS.spotAnims.laserEastCharge.id,
    fire: COLOSSEUM_ASSETS.spotAnims.laserEastFire.id,
  },
  [Edge.NORTH]: {
    charge: COLOSSEUM_ASSETS.spotAnims.laserSouthCharge.id,
    fire: COLOSSEUM_ASSETS.spotAnims.laserSouthFire.id,
  },
  [Edge.EAST]: {
    charge: COLOSSEUM_ASSETS.spotAnims.laserWestCharge.id,
    fire: COLOSSEUM_ASSETS.spotAnims.laserWestFire.id,
  },
};

/** The crystal's cache sequences. */
export enum LaserOrbAnimations {
  Appear = 10798,
  Disappear = 10800,
  Charge = 10801,
  Fire = 10802,
}

export class LaserOrb extends Entity {
  static readonly NPC_ID = COLOSSEUM_ASSETS.npcs.solCrystal.id;

  /** The sequence that starts this tick, for a client that draws the NPC. The client clears it. */
  animation: LaserOrbAnimations | null = LaserOrbAnimations.Appear;
  age = 0;
  moveTick = 2; // first step three ticks after it appears
  direction = { x: 0, y: 0 };
  lastLocation: Location;
  firingFreeze = 0;
  private hitFreeze = 3;
  private vanished = false;
  private boundaries: [Location, Location];

  static onEdge(region: Region, edge: Edge) {
    const boundaries = pickLocation(edge);
    return new LaserOrb(region, boundaries, edge);
  }

  constructor(
    region: Region,
    location: Location,
    public edge: Edge,
  ) {
    super(region, location);
    const pick = Math.floor(Math.random() * 2);
    this.boundaries = EDGE_BOUNDARIES[edge];
    let moveTowards = this.boundaries[pick];
    if (moveTowards.x === this.location.x && moveTowards.y === this.location.y) {
      moveTowards = this.boundaries[(pick + 1) % 2];
    }
    this.direction = {
      x: Math.sign(moveTowards.x - this.location.x),
      y: Math.sign(moveTowards.y - this.location.y),
    };
    this.lastLocation = {
      x: this.location.x,
      y: this.location.y,
    };
  }

  create3dModel() {
    return LaserOrbModel.forLaserOrb(this);
  }

  opacity(tickPercent) {
    return 0.5;
  }

  get showBeam() {
    return this.firingFreeze >= 2 && this.firingFreeze <= 6;
  }

  beamPercent(tickPercent) {
    return _.clamp(6 - this.firingFreeze + tickPercent, 0, 1);
  }

  projectilePercent(tickPercent) {
    return _.clamp(2 - this.firingFreeze + tickPercent, 0, 1);
  }

  /** Beams land seven ticks after firing, or six when the boss is enraged. */
  public fire(enraged = false) {
    if (this.moveTick === 1) {
      // The recorded crystals never step on the tick a volley starts. Take back the step made earlier this tick.
      if (this.location.x !== this.lastLocation.x || this.location.y !== this.lastLocation.y) {
        this.direction = {
          x: this.location.x - this.lastLocation.x,
          y: this.location.y - this.lastLocation.y,
        };
      }
      this.location = { ...this.lastLocation };
    }
    this.firingFreeze = 9;
    this.hitFreeze = enraged ? 4 : 3;
    const { charge, fire } = LASER_SPOT_ANIMS[this.edge];
    DelayedAction.registerDelayedAction(new DelayedAction(() => {
      this.playVolley(LaserOrbAnimations.Charge, charge);
    }, 3));
    DelayedAction.registerDelayedAction(new DelayedAction(() => {
      this.playVolley(LaserOrbAnimations.Fire, fire, COLOSSEUM_ASSETS.spotAnims.laserImpact.id);
    }, enraged ? 6 : 7));
  }

  /** The crystal vanishes with the boss and is gone on the next tick. */
  vanish() {
    this.vanished = true;
    this.animation = LaserOrbAnimations.Disappear;
    DelayedAction.registerDelayedAction(new DelayedAction(() => this.region.removeEntity(this), 1));
  }

  /** A beam due on the boss's death tick still shows, but the crystal vanishes. Later ones never start. */
  private playVolley(animation: LaserOrbAnimations, spotAnimId: number, impactId?: number) {
    if (!this.vanished) this.animation = animation;
    else if (this.animation !== LaserOrbAnimations.Disappear) return;
    this.spawnLaserLine(spotAnimId, impactId);
  }

  /** The line starts one tile in from the orb. The impact plays on the wall behind its last tile. */
  private spawnLaserLine(spotAnimId: number, impactId?: number) {
    const direction = ORB_SHOOT_DIRECTIONS[this.edge];
    const length = this.edge === Edge.NORTH || this.edge === Edge.SOUTH
      ? LASER_LENGTH.vertical
      : LASER_LENGTH.horizontal;
    const spawn = (id: number, index: number, delay: number) =>
      this.region.addEntity(new GraphicsObject(
        this.region,
        {
          x: this.location.x + direction.x * index,
          y: this.location.y + direction.y * index,
        },
        id,
        { delay, height: 1 },
      ));
    for (let index = 1; index <= length; index++) spawn(spotAnimId, index, index * LASER_TILE_DELAY);
    if (impactId !== undefined) spawn(impactId, length + 1, length * LASER_TILE_DELAY);
  }

  get isFiring() {
    return this.firingFreeze > 0;
  }

  get color() {
    return "#FFFF66";
  }

  get collisionType() {
    return CollisionType.NONE;
  }

  get lineOfSight() {
    return LineOfSightMask.NONE;
  }

  get drawOutline() {
    return true;
  }

  get size() {
    return 1;
  }

  tick() {
    const player = this.region.players[0];
    if (this.firingFreeze <= 0 && this.moveTick <= 0) {
      this.lastLocation = {
        x: this.location.x,
        y: this.location.y,
      };
      this.location.x += this.direction.x;
      this.location.y += this.direction.y;
      // reverse direction
      if (
        (this.location.x === this.boundaries[0].x && this.location.y === this.boundaries[0].y) ||
        (this.location.x === this.boundaries[1].x && this.location.y === this.boundaries[1].y)
      ) {
        this.direction = { x: -this.direction.x, y: -this.direction.y };
      }
      this.moveTick = 2;
    }
    if (this.firingFreeze === this.hitFreeze) {
      if (this.isInLineWithPlayer()) {
        const damage = 60 + Math.floor(Random.get() * 20);
        player.addProjectile(new Projectile(null, damage, player, player, "typeless", { setDelay: 0 }));
      }
    }

    --this.moveTick;
    --this.firingFreeze;
  }

  isInLineWithPlayer() {
    const player = this.region.players[0];
    if (!player) return false;
    if ((this.edge === Edge.NORTH || this.edge === Edge.SOUTH) && player.location.x === this.location.x) {
      return true;
    }
    if ((this.edge === Edge.EAST || this.edge === Edge.WEST) && player.location.y === this.location.y) {
      return true;
    }
    return false;
  }

  getPerceivedLocation(tickPercent) {
    const percent = _.clamp((1 - this.moveTick + tickPercent) / 2, 0, 1);
    return {
      x: Pathing.linearInterpolation(this.lastLocation.x, this.location.x, percent),
      y: Pathing.linearInterpolation(this.lastLocation.y, this.location.y, percent),
      z: 0,
    };
  }
}
