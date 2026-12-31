import "../../../../test/setupFiles";
import { Manticore, Player, TestRegion } from "osrs-sdk";
import { JaguarWarrior, JavelinColossus, Minotaur, MinotaurAnimations, SerpentShaman, ShockwaveColossus } from "../js/mobs";
import { LineOfSightPillar1x1 } from "../js/mobs/LineOfSightPillar";
import { serpentEndCycle } from "../js/mobs/SerpentShaman";
import { shockwaveEndCycle } from "../js/mobs/ShockwaveColossus";

describe("Colosseum attack timing", () => {
  let region: TestRegion;
  let player: Player;

  beforeEach(() => {
    region = new TestRegion(40, 40);
    player = new Player(region, { x: 10, y: 10 });
    region.addPlayer(player);
  });

  // Distances are measured to the nearest occupied tile. Check both
  // sides of a damage tick boundary independently from visual timing.
  test.each([
    [SerpentShaman, serpentEndCycle, 1, 80, 3],
    [SerpentShaman, serpentEndCycle, 8, 99, 3],
    [SerpentShaman, serpentEndCycle, 9, 103, 4],
    [ShockwaveColossus, shockwaveEndCycle, 1, 92, 3],
    [ShockwaveColossus, shockwaveEndCycle, 4, 116, 3],
    [ShockwaveColossus, shockwaveEndCycle, 5, 124, 4],
    [ShockwaveColossus, shockwaveEndCycle, 11, 172, 5],
  ] as const)("%p using %p at distance %i ends at cycle %i and hits on tick %i", (Caster, endCycle, distance, end, tick) => {
    const caster = new Caster(region, { x: 10 + distance, y: 10 }, { aggro: player });
    caster.attackStyle = "magic";
    caster.attack();
    const shot = player.incomingProjectiles[0];
    expect(shot.distance).toBe(distance);
    expect(endCycle(shot.distance)).toBe(end);
    expect(shot.totalDelay - 1).toBe(tick);
  });

  test.each([
    [Minotaur, 21, 5],
    [JavelinColossus, 101, 1],
    [ShockwaveColossus, 101, 1],
    [Manticore, 101, 1],
  ] as const)("%p first regains Hitpoints on tick %i", (Npc, tick, amount) => {
    const npc = new Npc(region, { x: 20, y: 20 }, {});
    npc.currentStats.hitpoint = 100;
    for (let t = 1; t < tick; t++) npc.timerStep();
    expect(npc.currentStats.hitpoint).toBe(100);
    npc.timerStep();
    expect(npc.currentStats.hitpoint).toBe(100 + amount);
  });

  test("Jaguar claws roll three hits together", () => {
    const jaguar = new JaguarWarrior(region, { x: 11, y: 10 }, { aggro: player });
    jaguar.attackStyle = "slash";
    jaguar.attack();
    expect(player.incomingProjectiles.map(p => p.totalDelay)).toEqual([1, 1, 1]);
  });

  test.each([
    [18, 74, 4, 10, true],  // seven centre-to-centre
    [19, 74, 4, 10, false], // nearest edge is seven, centre is eight
    [18, 75, 4, 10, false],
    [18, 74, 10, 8, false], // northwest corner
    [18, 74, 14, 12, false], // southeast corner
  ] as const)("Minotaur heal at ally x=%i, hp=%i, player=(%i,%i)", (x, hp, px, py, heals) => {
    player.setLocation({ x: px, y: py });
    const minotaur = new Minotaur(region, { x: 11, y: 11 }, { aggro: player });
    const ally = new ShockwaveColossus(region, { x, y: 11 }, {});
    region.addMob(minotaur);
    region.addMob(ally);
    ally.stats.hitpoint = 100;
    ally.currentStats.hitpoint = hp;
    minotaur.attackDelay = 0;
    minotaur.attackIfPossible();
    expect(ally.currentStats.hitpoint).toBe(heals ? 100 : hp);
  });

  test("Minotaur needs line of sight to the middle of a large ally", () => {
    player.setLocation({ x: 4, y: 10 });
    const minotaur = new Minotaur(region, { x: 11, y: 11 }, { aggro: player });
    const ally = new ShockwaveColossus(region, { x: 17, y: 14 }, {});
    region.addMob(minotaur);
    region.addMob(ally);
    ally.currentStats.hitpoint = 1;
    minotaur.attackDelay = 0;
    const blocker = new LineOfSightPillar1x1(region, { x: 15, y: 12 });
    region.addEntity(blocker);
    minotaur.attackIfPossible();
    expect(ally.currentStats.hitpoint).toBe(1);
    region.removeEntity(blocker);
    minotaur.attackIfPossible();
    expect(ally.currentStats.hitpoint).toBe(ally.stats.hitpoint);
  });

  test("Minotaur uses melee first and heals only visible wounded allies", () => {
    const minotaur = new Minotaur(region, { x: 11, y: 11 }, { aggro: player });
    const ally = new SerpentShaman(region, { x: 18, y: 10 }, {});
    region.addMob(minotaur);
    region.addMob(ally);
    ally.currentStats.hitpoint = 1;
    minotaur.attackDelay = 0;
    minotaur.attackIfPossible();
    expect(player.incomingProjectiles.map(p => p.totalDelay)).toEqual([2]);
    expect(ally.currentStats.hitpoint).toBe(1);

    player.setLocation({ x: 4, y: 10 });
    minotaur.attackDelay = 0;
    const pillar = new LineOfSightPillar1x1(region, { x: 16, y: 10 });
    region.addEntity(pillar);
    minotaur.attackIfPossible();
    expect(ally.currentStats.hitpoint).toBe(1);
    region.removeEntity(pillar);
    const animation = jest.spyOn(minotaur, "playAnimation");
    minotaur.attackIfPossible();
    expect(ally.currentStats.hitpoint).toBe(ally.stats.hitpoint);
    expect(animation).toHaveBeenCalledWith(MinotaurAnimations.Heal, expect.any(Boolean));
    expect(minotaur.attackDelay).toBe(10);

    // Back in reach, the player takes no melee until the tenth tick.
    player.setLocation({ x: 10, y: 10 });
    for (let tick = 1; tick <= 10; tick++) {
      minotaur.timerStep();
      minotaur.attackIfPossible();
      expect(player.incomingProjectiles).toHaveLength(tick < 10 ? 1 : 2);
    }
  });
});
