"use strict";

import _ from "lodash";

import { DelayedAction, Entity, Region, CollisionType, LineOfSightMask, Random, Projectile, Pathing, Location, UILayerProjector } from "osrs-sdk";

import { SolarFlareModel } from "../rendering/SolarFlareModel";

const DEBUG_SOLAR_FLARE_TIMING = false;

export class SolarFlareOrb extends Entity {
  moveTick = 4;
  waitTicks = 4;
  direction = { x: 0, y: 0 };
  lastLocation: Location;
  private boundaries: [Location, Location, Location, Location];
  private nextPositionIndex: number;

  constructor(
    region: Region,
    location: Location,
    private level: number,
    startAtIndex: number
  ) {
    super(region, location);
    this.boundaries = [
       { x: location.x, y: location.y }, 
       { x: location.x + 4, y: location.y },
       { x: location.x + 4, y: location.y + 4 },
       { x: location.x, y: location.y + 4 }
    ];
    this.location = { ...this.boundaries[startAtIndex] };
    this.nextPositionIndex = (startAtIndex + 1) % 4;
    const moveTowards = this.boundaries[this.nextPositionIndex];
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
    return SolarFlareModel.forSolarFlare(this);
  }

  opacity(tickPercent) {
    return 0.5;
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
    if (
      this.moveTick <= 0 &&
      player.dying < 0 &&
      player.location.x === this.location.x &&
      player.location.y === this.location.y
    ) {
      // Logged: 10 to 20 at every tier (90, 93 and 27 hits), though the modifier's text promises more above tier 1.
      const damage = 10 + Math.floor(Random.get() * 11);
      // The overlap is detected before the flare leaves its current tile.
      // Queue after player processing so the hitsplat lands next tick.
      DelayedAction.registerDelayedAction(
        new DelayedAction(
          () => player.addProjectile(new Projectile(null, damage, player, player, "typeless", { setDelay: 0 })),
          0,
        ),
      );
      if (this.level === 3) {
        // Logged: protection prayers go off the tick before the damage. Others stay on.
        for (const style of ["Melee", "Range", "Magic"]) {
          const prayer = player.prayerController.findPrayerByName(`Protect from ${style}`);
          // At once, and the player can turn it straight back on.
          if (prayer?.isActive) prayer.disableForTicks(0);
        }
      }
    }
    if (this.waitTicks <= 0 && this.moveTick <= 0) {
      this.lastLocation = {
        x: this.location.x,
        y: this.location.y,
      };
      this.location.x += this.direction.x;
      this.location.y += this.direction.y;
      // reverse direction
      const destination = this.boundaries[this.nextPositionIndex];
      if (this.location.x === destination.x && this.location.y === destination.y) {
        this.nextPositionIndex = (this.nextPositionIndex + 1) % 4;
        const moveTowards = this.boundaries[this.nextPositionIndex];
        this.direction = {
          x: Math.sign(moveTowards.x - this.location.x),
          y: Math.sign(moveTowards.y - this.location.y),
        };
        if (this.level === 1) {
          this.waitTicks = 7;
        } else if (this.level === 3) {
          this.waitTicks = 2;
        }
      }
      this.moveTick = this.level <= 2 ? 2 : 1;
    }
    --this.moveTick;
    --this.waitTicks;
  }

  public setLevel(level: number) {
    this.level = _.clamp(level, 1, 3);
  }

  getPerceivedLocation(tickPercent) {
    const offset = this.level <= 2 ? 1 : 0;
    const ticksPerTile = this.level <= 2 ? 2.0 : 1.0;
    const percent = _.clamp((offset - this.moveTick + tickPercent) / ticksPerTile, 0, 1);
    return {
      x: Pathing.linearInterpolation(this.lastLocation.x, this.location.x, percent),
      y: Pathing.linearInterpolation(this.lastLocation.y, this.location.y, percent),
      z: 0
    }
  }
  override drawUILayer(
    tickPercent: number,
    projector: UILayerProjector,
    context: OffscreenCanvasRenderingContext2D,
    scale: number,
  ) {
    super.drawUILayer(tickPercent, projector, context, scale);
    if (DEBUG_SOLAR_FLARE_TIMING) {
      // draw attack delay
      const hitsplatPosition = projector.atHeight(projector.logicalHeight * 0.5);
      context.save();
      context.translate(hitsplatPosition.x, hitsplatPosition.y);
      const text = `${this.moveTick} | ${this.waitTicks}`;
      context.font = "18px Stats_11";
      context.textAlign = "center";
      context.lineWidth = 3;
      context.strokeStyle = "#000000";
      context.strokeText(text, 0, 42);
      context.fillStyle = "#FFFF00";
      context.fillText(text, 0, 42);
      context.restore();
    }
  }
}
