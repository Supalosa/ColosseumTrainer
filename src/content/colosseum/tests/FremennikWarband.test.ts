import "../../../../test/setupFiles";

import {
  DelayedAction,
  Entity,
  MagicWeapon,
  MeleeWeapon,
  Pathing,
  Random,
  RangedWeapon,
  Settings,
  TestNpc,
  TestRegion,
  Viewport,
  World,
} from "osrs-sdk";

import {
  FremennikPosition,
  FremennikWarbandArcher,
  FremennikWarbandBerserker,
  FremennikWarbandSeer,
} from "../js/mobs/FremennikWarband";

class OneTileTarget extends TestNpc {
  override get size() {
    return 1;
  }
}

const formation = (
  Warbander: typeof FremennikWarbandArcher | typeof FremennikWarbandSeer | typeof FremennikWarbandBerserker,
): { positionPriority: [FremennikPosition, ...FremennikPosition[]] } => ({
  positionPriority: (Warbander === FremennikWarbandArcher ? ["west", "south"]
    : Warbander === FremennikWarbandSeer ? ["east", "south"]
    : ["north", "south"]),
});

describe("Fremennik warband", () => {
  let region: TestRegion;
  let world: World;
  let target: TestNpc;

  const tick = (count = 1) => {
    for (let index = 0; index < count; index++) {
      world.globalTickCounter++;
      world.tickRegion(region);
    }
  };

  beforeEach(() => {
    Settings.inputDelay = 0;
    DelayedAction.reset();
    Viewport.viewport = { tick: jest.fn() } as unknown as Viewport;
    region = new TestRegion(40, 40);
    world = new World();
    region.world = world;
    (region as TestRegion & { getWaveTick: () => number }).getWaveTick = () => world.globalTickCounter - 1;
    world.addRegion(region);
    target = new OneTileTarget(region, { x: 20, y: 20 }, {});
    target.freeze(Number.MAX_SAFE_INTEGER);
    region.addMob(target);
  });

  test.each([
    [FremennikWarbandBerserker, 3, "stab"],
    [FremennikWarbandSeer, 4, "magic"],
    [FremennikWarbandArcher, 5, "range"],
  ])("%p first attacks on its fixed wave-start phase", (Warbander, firstAttackTick, style) => {
    const mob = new Warbander(region, { x: 20, y: 21 }, { ...formation(Warbander), aggro: target, cooldown: firstAttackTick });
    const attack = jest.spyOn(mob.weapons[style], "attack");
    region.addMob(mob);

    tick(firstAttackTick - 1);
    expect(attack).not.toHaveBeenCalled();
    tick();
    expect(attack).toHaveBeenCalledTimes(1);
  });

  test("runs two tiles and skips an attack without shifting its six-tick cycle", () => {
    const archer = new FremennikWarbandArcher(region, { x: 20, y: 26 }, { ...formation(FremennikWarbandArcher), aggro: target, cooldown: 1 });
    const attack = jest.spyOn(archer.weapons.range, "attack");
    region.addMob(archer);

    tick();
    expect(archer.location).toEqual({ x: 20, y: 24 });
    expect(attack).not.toHaveBeenCalled();

    tick(3);
    expect(attack).not.toHaveBeenCalled();
    tick();
    expect(attack).toHaveBeenCalledTimes(1);
  });

  test("moves through tiles occupied by other NPCs", () => {
    const blocker = new TestNpc(region, { x: 19, y: 20 }, {});
    const archer = new FremennikWarbandArcher(region, { x: 19, y: 21 }, { ...formation(FremennikWarbandArcher), aggro: target });
    region.addMob(blocker);
    region.addMob(archer);

    tick();

    expect(archer.location).toEqual(blocker.location);
  });

  test.each([
    [FremennikWarbandBerserker, { x: 20, y: 21 }, { x: 20, y: 19 }],
    [FremennikWarbandArcher, { x: 21, y: 20 }, { x: 19, y: 20 }],
    [FremennikWarbandSeer, { x: 19, y: 20 }, { x: 21, y: 20 }],
  ])("%p runs into its formation position beside the target", (Warbander, start, expected) => {
    const mob = new Warbander(region, start, { ...formation(Warbander), aggro: target, cooldown: 6 });
    region.addMob(mob);

    tick();

    expect(mob.location).toEqual(expected);
  });

  test.each([
    [FremennikWarbandBerserker, { x: 20, y: 21 }, { x: 20, y: 19 }],
    [FremennikWarbandArcher, { x: 21, y: 20 }, { x: 19, y: 20 }],
    [FremennikWarbandSeer, { x: 19, y: 20 }, { x: 21, y: 20 }],
  ])("%p faces its travel direction until visually stationary", (Warbander, start, destination) => {
    const mob = new Warbander(region, start, { ...formation(Warbander), aggro: target, cooldown: 6 });
    const rotation = jest.spyOn(mob as unknown as { getTargetRotation: (percent: number) => number }, "getTargetRotation");
    region.addMob(mob);
    tick();

    let frames = 0;
    while (mob.visualPath.length > 0 && frames++ < 100) {
      mob.clientTick(0);
      expect(rotation.mock.results[rotation.mock.results.length - 1].value).toBeCloseTo(
        -Pathing.angle(start.x, start.y, destination.x, destination.y),
      );
      expect(mob.aggro).toBe(target);
    }
    expect(mob.visualPath).toHaveLength(0);

    // Let render interpolation settle before checking stationary target facing.
    mob.getPerceivedLocation = () => ({ ...mob.perceivedLocation, z: 0 });
    mob.clientTick(0);
    expect(rotation.mock.results[rotation.mock.results.length - 1].value).toBeCloseTo(
      -Pathing.angle(destination.x, destination.y, target.location.x, target.location.y),
    );
  });

  test.each([
    [FremennikWarbandArcher, { x: 21, y: 20 }, { x: 19, y: 20 }],
    [FremennikWarbandSeer, { x: 19, y: 20 }, { x: 21, y: 20 }],
    [FremennikWarbandBerserker, { x: 19, y: 20 }, { x: 20, y: 19 }],
  ])("%p falls back south when its preferred tile is blocked, then returns when clear", (Warbander, start, preferred) => {
    const mob = new Warbander(region, start, { ...formation(Warbander), aggro: target });
    region.addMob(mob);
    const blocker = new Entity(region, preferred);
    region.entities.push(blocker);

    tick(3);

    expect(mob.location).toEqual({ x: 20, y: 21 });
    region.entities.splice(region.entities.indexOf(blocker), 1);
    tick(3);
    expect(mob.location).toEqual(preferred);
  });

  test.each([
    [FremennikWarbandArcher, { x: 19, y: 20 }, { x: 18, y: 20 }, { x: 17, y: 20 }],
    [FremennikWarbandSeer, { x: 21, y: 20 }, { x: 22, y: 20 }, { x: 23, y: 20 }],
    [FremennikWarbandBerserker, { x: 20, y: 19 }, { x: 20, y: 18 }, { x: 20, y: 17 }],
  ])("%p retreats when the target's move leaves it in position", (Warbander, position, targetStart, retreat) => {
    const start = { ...target.location };
    target.location = targetStart;
    const mob = new Warbander(region, position, { positionPriority: [formation(Warbander).positionPriority[0]], aggro: target });
    region.addMob(mob);
    tick();
    mob.location = { ...position };
    target.location = start;

    tick();
    expect(mob.location).toEqual(retreat);
    tick();
    expect(mob.location).toEqual(position);
  });

  test("a retreating berserker goes south when north of the target's old tile is blocked", () => {
    const berserker = new FremennikWarbandBerserker(region, { x: 20, y: 19 }, { ...formation(FremennikWarbandBerserker), aggro: target });
    region.entities.push(new Entity(region, { x: 20, y: 17 }));
    target.location = { x: 20, y: 18 };
    region.addMob(berserker);
    tick();
    expect(berserker.location).toEqual({ x: 20, y: 19 });

    target.location = { x: 20, y: 20 };
    tick();
    expect(berserker.location).toEqual({ x: 20, y: 21 });
    tick();
    expect(berserker.location).toEqual({ x: 20, y: 19 });
  });

  test("a seer on its south fallback tile retreats to the side of the target's old tile", () => {
    const seer = new FremennikWarbandSeer(region, { x: 20, y: 21 }, { ...formation(FremennikWarbandSeer), aggro: target });
    region.entities.push(new Entity(region, { x: 21, y: 20 }));
    target.location = { x: 18, y: 20 };
    region.addMob(seer);
    tick();
    seer.location = { x: 20, y: 21 };
    target.location = { x: 20, y: 20 };

    tick();
    expect(seer.location).toEqual({ x: 19, y: 20 });
    tick();
    expect(seer.location).toEqual({ x: 20, y: 21 });
  });

  test("runs its full two tiles around a corner", () => {
    const berserker = new FremennikWarbandBerserker(region, { x: 22, y: 19 }, { ...formation(FremennikWarbandBerserker), aggro: target });
    // A pillar covers x 19-21, y 17-19, so north of the target is blocked.
    region.entities.push(...[17, 18, 19].flatMap((y) => [19, 20, 21].map((x) => new Entity(region, { x, y }))));
    region.addMob(berserker);

    tick();
    expect(berserker.location).toEqual({ x: 21, y: 20 });
    tick();
    expect(berserker.location).toEqual({ x: 20, y: 21 });
  });

  test.each([FremennikWarbandArcher, FremennikWarbandSeer, FremennikWarbandBerserker])(
    "%p can take the south formation slot as a fourth member",
    (Warbander) => {
      const regular = new Warbander(region, { x: 19, y: 22 }, { ...formation(Warbander), aggro: target });
      const fourth = new Warbander(region, { x: 23, y: 22 }, { positionPriority: ["south"], aggro: target });
      region.addMob(regular);
      region.addMob(fourth);

      tick(4);

      expect(fourth.location).toEqual({ x: 20, y: 21 });
      const regularPosition = Warbander === FremennikWarbandArcher ? { x: 19, y: 20 }
        : Warbander === FremennikWarbandSeer ? { x: 21, y: 20 }
        : { x: 20, y: 19 };
      expect(regular.location).toEqual(regularPosition);
    },
  );

  test.each([FremennikWarbandArcher, FremennikWarbandSeer, FremennikWarbandBerserker])(
    "%p follows its configured position priority even when west is closer",
    (Warbander) => {
      const mob = new Warbander(region, { x: 19, y: 20 }, {
        positionPriority: ["east", "south", "west"], aggro: target,
      });
      region.entities.push(new Entity(region, { x: 21, y: 20 }));
      region.addMob(mob);

      tick(3);

      expect(mob.location).toEqual({ x: 20, y: 21 });
    },
  );

  test("a frozen archer can attack from two tiles away", () => {
    const archer = new FremennikWarbandArcher(region, { x: 20, y: 22 }, { ...formation(FremennikWarbandArcher), aggro: target, cooldown: 1 });
    const attack = jest.spyOn(archer.weapons.range, "attack");
    archer.freeze(10);
    region.addMob(archer);

    world.globalTickCounter = 4;
    tick();

    expect(archer.location).toEqual({ x: 20, y: 22 });
    expect(attack).toHaveBeenCalledTimes(1);
  });

  test.each([
    [FremennikWarbandArcher, MeleeWeapon, RangedWeapon],
    [FremennikWarbandSeer, RangedWeapon, MagicWeapon],
    [FremennikWarbandBerserker, MagicWeapon, MeleeWeapon],
  ])("%p guarantees max hits from its weakness only", (Warbander, WeaknessWeapon, OtherWeapon) => {
    const attacker = new TestNpc(region, { x: 20, y: 21 }, {});
    const warbander = new Warbander(region, { x: 20, y: 20 }, formation(Warbander));
    const weaknessWeapon = new WeaknessWeapon();
    const otherWeapon = new OtherWeapon();
    jest.spyOn(weaknessWeapon, "_maxHit").mockReturnValue(10);
    jest.spyOn(otherWeapon, "_maxHit").mockReturnValue(10);
    const originalRandom = Random.randomFn;
    Random.setRandom(() => 1);

    weaknessWeapon.attack(attacker, warbander, {});
    expect(weaknessWeapon.damageRoll).toBe(10);

    otherWeapon.attack(attacker, warbander, {});
    expect(otherWeapon.damageRoll).toBe(0);
    Random.setRandom(originalRandom);
  });

  test("uses the confirmed archer and seer projectile spot animations", () => {
    const archer = new FremennikWarbandArcher(region, { x: 20, y: 21 }, { ...formation(FremennikWarbandArcher), aggro: target });
    const seer = new FremennikWarbandSeer(region, { x: 21, y: 20 }, { ...formation(FremennikWarbandSeer), aggro: target });

    archer.attackStyle = archer.attackStyleForNewAttack();
    seer.attackStyle = seer.attackStyleForNewAttack();
    archer.attack();
    seer.attack();

    expect(target.incomingProjectiles[0].options.visuals.spotAnim.id).toBe(9);
    expect(target.incomingProjectiles[1].options.visuals.spotAnim.id).toBe(130);
  });
});
