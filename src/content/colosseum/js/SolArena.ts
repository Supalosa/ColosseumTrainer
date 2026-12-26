import type { Player, Region } from "osrs-sdk";
import { WallMan } from "./entities/WallMan";
import { SolHeredit } from "./mobs/SolHeredit";

export function spawnSol(region: Region, player: Player, walls = true) {
  const wallModelAt = (x: number, y: number) => {
    // Corner pillars overlap the perimeter at x 19..20 / 33..34 and
    // y 18..19 / 32..33. Keep every blocker in those footprints invisible:
    // the cache scene already supplies the pillar geometry, including the
    // outer corner tiles reached by both perimeter loops.
    const inCornerPillar = (x <= 20 || x >= 33) && (y <= 19 || y >= 32);
    return inCornerPillar ? null : (x + y) % 2 === 0 ? 50963 : 50964;
  };

  if (walls) {
    for (let xx = 19; xx <= 34; ++xx) {
      const wallModel = wallModelAt(xx, 18);
      region.addEntity(new WallMan(region, { x: xx, y: 18 }, wallModel));
      region.addEntity(new WallMan(region, { x: xx, y: 33 }, wallModelAt(xx, 33)));
    }

    for (let yy = 18; yy <= 33; ++yy) {
      region.addEntity(new WallMan(region, { x: 19, y: yy }, wallModelAt(19, yy)));
      region.addEntity(new WallMan(region, { x: 34, y: yy }, wallModelAt(34, yy)));
    }
    // Additional blockers sit just inside the corner pillars and remain
    // invisible; only the open perimeter needs cache-rendered models.
    region.addEntity(new WallMan(region, { x: 33, y: 19 }, null));
    region.addEntity(new WallMan(region, { x: 20, y: 19 }, null));
    region.addEntity(new WallMan(region, { x: 33, y: 32 }, null));
    region.addEntity(new WallMan(region, { x: 20, y: 32 }, null));
  }

  const sol = new SolHeredit(region, { x: 25, y: 24 }, { aggro: player });
  region.addMob(sol);
  region.setBoss(sol);
}
