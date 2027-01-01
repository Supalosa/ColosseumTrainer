import "../../../../test/setupFiles";

import { DelayedAction, EquipmentControls, EquipmentTypes, Player, Random, Settings, TestRegion, Viewport, World } from "osrs-sdk";
import { colosseumSettings } from "../js/ColosseumSettings";
import { Edge, LaserOrb } from "../js/entities/LaserOrb";
import { Attacks, SolHeredit } from "../js/mobs/SolHeredit";

type SolGrappleTestAccess = {
  attackGrapple(): number;
  grappleParryMessage: string | null;
};

// sol heredit movement tests
describe("sol heredit attacks", () => {
  let region: TestRegion;
  let world: World;
  let player: Player;
  let boss: SolHeredit;

  const reset = () => {
    Settings.inputDelay = 0;
    DelayedAction.reset();
    region = new TestRegion(30, 30);
    world = new World();
    region.world = world;
    world.addRegion(region);
    Viewport.setupViewport(region, document.createElement("canvas"), document.createElement("div"), true);
    Viewport.viewport.tick = jest.fn();
    player = new Player(region, { x: 15, y: 15 });
    boss = new SolHeredit(region, { x: 13, y: 20 }, { aggro: player });
    boss.stunned = 0;
    boss.frozen = 0;
    boss.attackDelay = -1;
    region.addPlayer(player);
    Viewport.viewport.setPlayer(player);
  };

  beforeEach(() => {
    reset();
  });

  // checking the timing between the attack sequence starting and taking damage
  test("check timing of damage is correct", () => {
    // TestRegion uses local coordinates rather than the Colosseum arena's
    // world bounds; allow the attack to create its slam entities here.
    jest.spyOn(boss as any, "isArenaTile").mockReturnValue(true);
    boss.setAggro(player);
    region.addMob(boss);

    boss.forceAttack = Attacks.SPEAR;
    world.tickWorld();
    expect(boss.firstSpear).toEqual(false);
    world.tickWorld(2);
    expect(player.currentStats.hitpoint).toEqual(99);
    // Move onto one of the generated slam tiles so this test checks timing
    // independently of the spear pattern's geometry.
    expect(region.entities.length).toBeGreaterThan(0);
    player.setLocation({ ...region.entities[0].location });
    world.tickWorld();
    // player got hit once the delayed ground slam resolves
    expect(player.currentStats.hitpoint).toBeLessThan(99);
    const hp = player.currentStats.hitpoint;
    world.tickWorld(3);
    boss.forceAttack = Attacks.SPEAR;
    expect(boss.firstSpear).toEqual(false);
    world.tickWorld();
    expect(boss.firstSpear).toEqual(true);
    world.tickWorld();
    expect(player.currentStats.hitpoint).toEqual(hp);
    world.tickWorld(2);
    // player got hit again
    expect(player.currentStats.hitpoint).toBeLessThan(hp);
  });

  test("check boss must be adjacent for one tick to attack", () => {
    boss.setAggro(player);
    region.addMob(boss);
    boss.setLocation({ x: 13, y: 24 });

    world.tickWorld();
    expect(boss.location.y).toEqual(22);
    expect(boss.hasLOS).toEqual(false);
    expect(boss.attackDelay).toBeLessThan(0);
    world.tickWorld();
    expect(boss.location.y).toEqual(20);
    expect(boss.hasLOS).toEqual(false);
    // does not attack here
    expect(boss.attackDelay).toBeLessThan(0);
    world.tickWorld();
    expect(boss.location.y).toEqual(20);
    expect(boss.attackDelay).toBeGreaterThan(0);
  });

  test("check moving one tick at a time delays attack", () => {
    boss.setAggro(player);
    region.addMob(boss);
    boss.setLocation({ x: 13, y: 23 });
    world.tickWorld();
    expect(boss.location.y).toEqual(21);

    for (let yy = 14; yy > 5; --yy) {
      player.moveTo(13, yy);
      world.tickWorld();
      expect(boss.location.y).toEqual(yy + 6);
      expect(boss.hasLOS).toEqual(false);
      expect(boss.attackDelay).toBeLessThan(0);
    }
  });

  test("a phase transition does not reset the two autos required between specials", () => {
    // The special is the final weighted-pool entry, so select it as soon as the cooldown permits.
    const random = jest.spyOn(Random, "get").mockReturnValue(0.85);
    jest.spyOn(boss as any, "tryPlacePool").mockImplementation(() => {});
    boss.setAggro(player);
    region.addMob(boss);
    boss.phaseId = 3;
    boss.specialAttackCooldown = 1; // one auto since the last special
    boss.forceAttack = Attacks.PHASE_TRANSITION;

    world.tickWorld();
    expect(boss.specialAttackCooldown).toEqual(1);
    expect(boss.forceAttack).toEqual(Attacks.SPEAR);
    world.tickWorld(7);
    expect(boss.specialAttackCooldown).toEqual(0);
    expect((boss as any).selectAttack()).toEqual(Attacks.TRIPLE_LONG);

    random.mockRestore();
  });

  describe("slam tiles", () => {
    // Offsets from the boss's south-west tile, with y pointing north.
    const slam = (attack: string, bossTile: { x: number; y: number }, playerOffset: [number, number]) => {
      boss.setLocation(bossTile);
      player.setLocation({ x: bossTile.x + playerOffset[0], y: bossTile.y - playerOffset[1] });
      boss.setAggro(player);
      region.entities = [];
      (boss as any)[attack]();
      return new Set(region.entities.map(({ location }) => `${location.x - bossTile.x},${bossTile.y - location.y}`));
    };
    const square = (from: number, to: number) => {
      const tiles: string[] = [];
      for (let x = from; x <= to; x++) for (let y = from; y <= to; y++) tiles.push(`${x},${y}`);
      return tiles;
    };

    test("the second spear covers the boss, the attacked row and three lanes", () => {
      const lanes: string[] = [];
      for (const y of [0, 2, 4]) for (let x = 6; x <= 12; x++) lanes.push(`${x},${y}`);
      const row = [0, 1, 2, 3, 4].map((y) => `5,${y}`);
      expect(slam("doSecondSpear", { x: 20, y: 28 }, [5, 2])).toEqual(new Set([...square(0, 4), ...row, ...lanes]));
    });

    test("a diagonal second spear covers the boss and three short lines", () => {
      const lines = ["-1,-1", "-2,-2", "-3,-3", "-1,2", "-2,1", "-3,0", "2,-1", "1,-2", "0,-3"];
      expect(slam("doSecondSpear", { x: 25, y: 28 }, [-1, -1])).toEqual(new Set([...square(0, 4), ...lines]));
    });

    test("the shield reaches ten tiles and skips the corner pillars", () => {
      // The centre is at 23,28, so the arena's east side is exactly ten tiles away.
      const tiles = slam("doFirstShield", { x: 21, y: 30 }, [2, 5]);
      expect(tiles.has("12,2")).toBe(true);
      expect(tiles.has("12,11")).toBe(false);
      // One tile further west, that side is out of reach.
      expect(slam("doFirstShield", { x: 20, y: 30 }, [2, 5]).has("13,2")).toBe(false);
    });
  });

  test("the first crystal fires with the first attack after it appears", () => {
    boss.setAggro(player);
    region.addMob(boss);
    jest.spyOn(boss as any, "tryPlacePool").mockImplementation(() => {});
    boss.phaseId = 0;
    boss.currentStats.hitpoint = 1349;
    boss.laserOrbCooldown = 20;
    const fire = jest.spyOn(boss as any, "fireOrbs").mockImplementation(() => {});
    world.tickWorld(7);
    expect(boss.laserOrbs).toHaveLength(1);
    expect(fire).not.toHaveBeenCalled();
    world.tickWorld();
    expect(fire).toHaveBeenCalledTimes(1);
  });

  test("a phase call surrounds the player with pools at fixed distances, inside the arena", () => {
    for (const [x, y] of [[27, 25], [20, 19], [33, 26]]) {
      reset();
      region.addMob(boss);
      player.setLocation({ x, y });
      const pools = jest.spyOn(boss as any, "tryPlacePool");
      boss.setAggro(player);
      (boss as any).phaseTransition(1);
      DelayedAction.afterNpcTick();
      DelayedAction.tick();
      DelayedAction.afterNpcTick();
      const tiles = pools.mock.calls as [number, number][];
      expect(tiles.map(([px, py]) => Math.max(Math.abs(px - x), Math.abs(py - y)))).toEqual([0, 1, 2, 3, 4, 4]);
      expect(tiles.every(([px, py]) => px >= 20 && px <= 33 && py >= 19 && py <= 32)).toBe(true);
    }
  });

  test("he attacks at exactly a phase's Hitpoints and calls it below them", () => {
    boss.setAggro(player);
    region.addMob(boss);
    boss.phaseId = 2;
    boss.currentStats.hitpoint = 750;
    world.tickWorld();
    expect([boss.phaseId, boss.attackDelay > 0]).toEqual([2, true]);
    boss.attackDelay = 0;
    boss.currentStats.hitpoint = 749;
    player.currentStats.hitpoint = 99;
    world.tickWorld();
    expect([boss.phaseId, boss.overheadText]).toEqual([3, "You can't win!"]);
  });

  test("a phase skip calls that phase with its crystals, and going back clears the pools", () => {
    boss.setAggro(player);
    region.addMob(boss);
    const pools = () => region.entities.filter((entity) => entity.constructor.name === "SolSandPool").length;
    const skip = (phase: number) => {
      boss.attackDelay = 0;
      const back = boss.skipToPhase(phase);
      player.currentStats.hitpoint = 99;
      world.tickWorld();
      return [back, boss.currentStats.hitpoint, boss.phaseId, boss.laserOrbs.length, boss.overheadText];
    };
    (boss as any).tryPlacePool(20, 20);
    expect(skip(4)).toEqual([false, 374, 4, 4, "Ralos guides my hand!"]);
    expect(pools()).toBeGreaterThan(0);
    boss.setAggro(player);
    expect(skip(2)).toEqual([true, 1124, 2, 2, "Impressive. Let's see how you handle this..."]);
    world.tickWorld(); // his call places its pools a tick later
    boss.setAggro(player);
    expect(skip(0).slice(0, 4)).toEqual([true, 1500, 0, 0]);
    expect(pools()).toBe(0);
  });

  describe("with attacks turned off", () => {
    const ALL_ON = { useSpears: true, useShields: true, useTriple: true, useGrapple: true, usePhaseTransitions: true };
    const NONE = { useSpears: false, useShields: false, useTriple: false, useGrapple: false, usePhaseTransitions: false };
    afterEach(() => colosseumSettings.set(ALL_ON, false));

    /** What he would pick right after a special, over many rolls. */
    const picks = (phase: number, settings: Partial<typeof ALL_ON>) => {
      colosseumSettings.set({ ...NONE, ...settings }, false);
      boss.phaseId = phase;
      return Array.from(new Set(Array.from({ length: 60 }, () => {
        boss.specialAttackCooldown = 2;
        boss.forceAttack = Attacks.SPEAR;
        return (boss as any).selectAttack();
      }))).sort();
    };

    test("specials alone ignore the phase and cooldown", () => {
      expect(picks(0, { useTriple: true, useGrapple: true })).toEqual(["grapple", "triple_short"]);
      expect(picks(3, { useTriple: true, useGrapple: true, usePhaseTransitions: true })).toEqual(["grapple", "triple_long"]);
      expect(picks(0, { useGrapple: true })).toEqual(["grapple"]);
    });

    test("one auto keeps the cooldown, and nothing selected leaves him idle", () => {
      expect(picks(3, { useShields: true, useTriple: true, useGrapple: true })).toEqual(["shield"]);
      expect(picks(3, { usePhaseTransitions: true })).toEqual(["phase_transition"]);
      expect(picks(3, {})).toEqual([null]);
    });

    test("without transitions his phase still follows his Hitpoints", () => {
      colosseumSettings.set({ ...ALL_ON, usePhaseTransitions: false }, false);
      boss.setAggro(player);
      region.addMob(boss);
      boss.phaseId = 2;
      boss.currentStats.hitpoint = 749;
      world.tickWorld();
      expect([boss.phaseId, boss.overheadText, boss.laserOrbs.length]).toEqual([3, null, 0]);
      boss.attackDelay = 0;
      player.currentStats.hitpoint = 99;
      boss.skipToPhase(1);
      world.tickWorld();
      expect([boss.phaseId, boss.laserOrbs.length]).toEqual([1, 0]);
    });
  });

  // Recorded: north and south crystals start at the west end, east and west ones at the south end.
  test.each([
    ["north", Edge.NORTH, { x: 21, y: 19 }, { x: 1, y: 0 }],
    ["east", Edge.EAST, { x: 33, y: 31 }, { x: 0, y: -1 }],
    ["south", Edge.SOUTH, { x: 21, y: 32 }, { x: 1, y: 0 }],
    ["west", Edge.WEST, { x: 20, y: 31 }, { x: 0, y: -1 }],
  ])("the %s crystal starts near one end, steps towards it and then patrols its edge", (_name, edge, end, along) => {
    const random = jest.spyOn(Math, "random");
    const track = (roll: number, ticks: number, volley = -1) => {
      random.mockReturnValue(roll);
      const orb = LaserOrb.onEdge(region, edge);
      const at = () => {
        const offset = (orb.location.x - end.x) * along.x + (orb.location.y - end.y) * along.y;
        expect(orb.location).toEqual({ x: end.x + along.x * offset, y: end.y + along.y * offset });
        return offset;
      };
      const steps: [number, number][] = [[0, at()]];
      for (let tick = 1; tick <= ticks; tick++) {
        orb.tick();
        if (tick === volley) orb.fire();
        if (at() !== steps[steps.length - 1][1]) steps.push([tick, at()]);
      }
      return steps;
    };
    expect(track(0, 6)).toEqual([[0, 0], [4, 1], [6, 2]]);
    expect(track(0.5, 7)).toEqual([[0, 1], [3, 0], [5, 1], [7, 2]]);
    expect(track(0.99, 7)).toEqual([[0, 2], [3, 1], [5, 2], [7, 3]]);
    expect(track(0.99, 50).slice(10, 14)).toEqual([[21, 10], [23, 11], [25, 10], [27, 9]]);
    expect(track(0.99, 50).slice(-3)).toEqual([[45, 0], [47, 1], [49, 2]]);
    // A volley on a step's tick holds that step back until ten ticks later.
    expect(track(0.99, 15, 3)).toEqual([[0, 2], [13, 1], [15, 2]]);
    random.mockRestore();
  });

  test("sand pools stop hurting when the boss dies", () => {
    boss.setAggro(player);
    region.addMob(boss);
    (boss as any).tryPlacePool(player.location.x, player.location.y);
    const hit = jest.spyOn(player, "addProjectile");
    boss.dead();
    world.tickWorld(5);
    expect(hit).not.toHaveBeenCalled();
  });

  test("the final phase fires its lasers with the first attack and again after eleven ticks", () => {
    boss.setAggro(player);
    region.addMob(boss);
    jest.spyOn(boss as any, "tryPlacePool").mockImplementation(() => {});
    const pools = jest.spyOn(boss as any, "tryPlacePools").mockImplementation(() => {});
    boss.phaseId = 4;
    boss.currentStats.hitpoint = 149;
    const fire = jest.fn();
    boss.laserOrbs = [{ fire } as any];
    boss.laserOrbCooldown = 20;
    const selectAttack = (boss as any).selectAttack.bind(boss);
    jest.spyOn(boss as any, "selectAttack").mockImplementation(() =>
      boss.forceAttack === Attacks.PHASE_TRANSITION ? selectAttack() : Attacks.SHIELD);
    const fired: number[] = [], extraPools: number[] = [];
    for (let tick = 0; tick <= 22; tick++) {
      fire.mockClear();
      pools.mockClear();
      world.tickWorld();
      player.currentStats.hitpoint = 99;
      if (fire.mock.calls.length) fired.push(tick);
      if (pools.mock.calls.some(([, , distances]) => (distances as unknown[]).length === 1)) extraPools.push(tick);
    }
    // Attacks land on 7, 12, 17 and 22. Ten ticks after the first volley is too soon.
    expect(fired).toEqual([7, 22]);
    expect(fire).toHaveBeenCalledWith(true);
    expect([6, 7, 8]).toContain(extraPools[0]);
    expect(extraPools[1] - extraPools[0]).toEqual(3);
  });

  describe("triple attack tests", () => {
    beforeEach(() => {
      reset();
    });

    test("check triple attack (above 75%) has attack delay of 12", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.forceAttack = Attacks.TRIPLE_SHORT;
      world.tickWorld();
      expect(boss.attackDelay).toEqual(12);
    });

    test("check triple attack (between 50 and 75%) has attack delay of 11", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.phaseId = 2;
      boss.forceAttack = Attacks.TRIPLE_SHORT;
      world.tickWorld();
      expect(boss.attackDelay).toEqual(11);
    });

    test("check triple attack (below 50%) has attack delay of 12", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.phaseId = 3;
      boss.forceAttack = Attacks.TRIPLE_LONG;
      world.tickWorld();
      expect(boss.attackDelay).toEqual(12);
    });

    test("check short triple attack (above 50%) is blockable", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.phaseId = 1;
      boss.forceAttack = Attacks.TRIPLE_SHORT;
      world.tickWorld();
      expect(boss.attackDelay).toEqual(12);
      world.tickWorld(2);
      player.prayerController.findPrayerByName("Protect from Melee").activate(player);
      world.tickWorld();
      expect(player.currentStats.hitpoint).toEqual(99);
      player.prayerController.findPrayerByName("Protect from Melee").deactivate();
      world.tickWorld(2);
      player.prayerController.findPrayerByName("Protect from Melee").activate(player);
      world.tickWorld();
      expect(player.currentStats.hitpoint).toEqual(99);
      player.prayerController.findPrayerByName("Protect from Melee").deactivate();
      world.tickWorld(2);
      player.prayerController.findPrayerByName("Protect from Melee").activate(player);
      world.tickWorld();
      expect(player.currentStats.hitpoint).toEqual(99);
      player.prayerController.findPrayerByName("Protect from Melee").deactivate();
      world.tickWorld();
      expect(player.currentStats.hitpoint).toEqual(99);
    });

    test("check long triple attack (below 50%) is blockable", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.phaseId = 3;
      boss.forceAttack = Attacks.TRIPLE_LONG;
      world.tickWorld();
      expect(boss.attackDelay).toEqual(12);
      world.tickWorld(2);
      player.prayerController.findPrayerByName("Protect from Melee").activate(player);
      world.tickWorld();
      expect(player.currentStats.hitpoint).toEqual(99);
      player.prayerController.findPrayerByName("Protect from Melee").deactivate();
      world.tickWorld(2);
      player.prayerController.findPrayerByName("Protect from Melee").activate(player);
      world.tickWorld();
      expect(player.currentStats.hitpoint).toEqual(99);
      player.prayerController.findPrayerByName("Protect from Melee").deactivate();
      world.tickWorld(3);
      player.prayerController.findPrayerByName("Protect from Melee").activate(player);
      world.tickWorld();
      expect(player.currentStats.hitpoint).toEqual(99);
      player.prayerController.findPrayerByName("Protect from Melee").deactivate();
      world.tickWorld();
      expect(player.currentStats.hitpoint).toEqual(99);
    });

    test("check early melee prayer in triple fails", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.phaseId = 1;
      boss.forceAttack = Attacks.TRIPLE_SHORT;
      world.tickWorld();
      expect(boss.attackDelay).toEqual(12);
      world.tickWorld();
      player.prayerController.findPrayerByName("Protect from Melee").activate(player);
      world.tickWorld(2);
      expect(player.currentStats.hitpoint).toBeLessThan(99);
    });

    test("check early overhead prayer in triple fails, even with correct melee prayer", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.phaseId = 1;
      boss.forceAttack = Attacks.TRIPLE_SHORT;
      world.tickWorld();
      expect(boss.attackDelay).toEqual(12);
      world.tickWorld();
      player.prayerController.findPrayerByName("Protect from Range").activate(player);
      world.tickWorld();
      player.prayerController.findPrayerByName("Protect from Melee").activate(player);
      world.tickWorld();
      expect(player.currentStats.hitpoint).toBeLessThan(99);
    });

    test("check failed triple attack turns off overhead prayer", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.phaseId = 1;
      boss.forceAttack = Attacks.TRIPLE_SHORT;
      world.tickWorld();
      expect(boss.attackDelay).toEqual(12);
      world.tickWorld();
      player.prayerController.findPrayerByName("Protect from Range").activate(player);
      world.tickWorld(2);
      expect(player.currentStats.hitpoint).toBeLessThan(99);
      expect(player.prayerController.findPrayerByName("Protect from Range").isActive).toBeFalsy();
    });
  });

  describe("grapple attack tests", () => {
    beforeEach(() => {
      new EquipmentControls();
      reset();
    });
    test("check grapple attack has attack delay of 7", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.forceAttack = Attacks.GRAPPLE;
      world.tickWorld();
      expect(boss.attackDelay).toEqual(7);
    });

    test("check grapple attack adds an equipment interaction", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.forceAttack = Attacks.GRAPPLE;
      expect(EquipmentControls.instance.equipmentInteractions).toHaveLength(1);
      world.tickWorld();
      expect(EquipmentControls.instance.equipmentInteractions).toHaveLength(2);
    });

    test("check grapple attack resets equipment interaction 4 ticks after attack", () => {
      boss.setAggro(player);
      region.addMob(boss);
      boss.forceAttack = Attacks.GRAPPLE;
      expect(EquipmentControls.instance.equipmentInteractions).toHaveLength(1);
      world.tickWorld(3);
      expect(EquipmentControls.instance.equipmentInteractions).toHaveLength(2);
      world.tickWorld(2);
      expect(EquipmentControls.instance.equipmentInteractions).toHaveLength(1);
    });

    test("check a final-two-tick grapple parry grants max damage rolls for the next attack", () => {
      // Start the grapple directly so this test isolates the parry reward from
      // Sol's movement and special-attack selection prerequisites.
      world.globalTickCounter = 1;
      const grapple = boss as unknown as SolGrappleTestAccess;
      grapple.attackGrapple();
      DelayedAction.afterNpcTick();
      DelayedAction.tick();
      world.tickWorld(3);
      Object.values(EquipmentTypes).forEach((slot) => EquipmentControls.instance.equipmentInteractions[0](slot));
      expect(grapple.grappleParryMessage).toBe("You perfectly parry Sol Heredit's grapple!");
      const hit = jest.spyOn(player, "addProjectile");
      world.tickWorld();
      expect(hit).not.toHaveBeenCalled();

      expect(boss.forceMaxDamageRollsOnNextIncomingAttack).toBe(true);
    });
  });
});
