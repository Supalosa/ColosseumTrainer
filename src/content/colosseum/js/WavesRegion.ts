import { cacheSound, Manticore, Random, Settings, Sound, SoundCache, TileMarker, Viewport } from "osrs-sdk";
import type { Loadout, Mob, Player } from "osrs-sdk";

import { noClientEffects, type ClientEffects } from "./ClientEffects";
import { colosseumLoadout } from "./ColosseumLoadout";
import { spawnSol } from "./SolArena";
import { ColosseumPlayer } from "./ColosseumPlayer";
import { ColosseumRegion } from "./ColosseumRegion";
import { ColosseumScene } from "./ColosseumScene";
import { colosseumSettings } from "./ColosseumSettings";
import { COLOSSEUM_ASSETS } from "../../../assets";
import {
  FremennikWarbandArcher,
  FremennikWarbandAnimations,
  FremennikWarbandBerserker,
  FremennikWarbandSeer,
  JavelinColossus,
  JaguarWarrior,
  JaguarWarriorAnimations,
  LineOfSightPillar1x1,
  LineOfSightPillar3x3,
  Minotaur,
  MinotaurAnimations,
  SerpentShaman,
  SerpentShamanAnimations,
  ShockwaveColossus,
} from "./mobs";
import { PHASE_TRANSITION_POINTS, SolHeredit } from "./mobs/SolHeredit";
import { withWaveSpawnPathing } from "./mobs/WaveSpawnPathing";
import { Quartet } from "./invocations/Quartet";
import { INVOCATIONS, type Invocation, type InvocationName, type InvocationTiers } from "./invocations";
import { decodeLosWaveUrl, losWaveToPreconstructed } from "./LosWaveUrl";
import type { PreconstructedNpc, PreconstructedReinforcements, PreconstructedWave } from "./PreconstructedWave";

const WaveSerpentShaman = withWaveSpawnPathing(SerpentShaman);
const WaveJavelinColossus = withWaveSpawnPathing(JavelinColossus);
const WaveJaguarWarrior = withWaveSpawnPathing(JaguarWarrior);
const WaveManticore = withWaveSpawnPathing(Manticore);
const WaveMinotaur = withWaveSpawnPathing(Minotaur);
const WaveShockwaveColossus = withWaveSpawnPathing(ShockwaveColossus);

export const WAVE_COMPOSITIONS = {
  1: { shaman: 1, javelin: 0, manticore: 0, shockwave: 0 },
  2: { shaman: 1, javelin: 1, manticore: 0, shockwave: 0 },
  3: { shaman: 1, javelin: 2, manticore: 0, shockwave: 0 },
  4: { shaman: 1, javelin: 0, manticore: 1, shockwave: 0 },
  5: { shaman: 1, javelin: 1, manticore: 1, shockwave: 0 },
  6: { shaman: 1, javelin: 2, manticore: 1, shockwave: 0 },
  7: { shaman: 0, javelin: 1, manticore: 1, shockwave: 1 },
  8: { shaman: 0, javelin: 2, manticore: 1, shockwave: 1 },
  9: { shaman: 0, javelin: 1, manticore: 2, shockwave: 0 },
  10: { shaman: 0, javelin: 2, manticore: 2, shockwave: 0 },
  11: { shaman: 0, javelin: 1, manticore: 2, shockwave: 1 },
  12: { sol: 1 },
} as const;

export type WaveNumber = keyof typeof WAVE_COMPOSITIONS;
export type ImportedReinforcements = PreconstructedReinforcements;

/**
 * The wave whose opening lineup these NPCs are, or null. Waves 1-11 each open
 * with a different lineup. A jaguar or minotaur means reinforcements have
 * already arrived, and a lineup missing an NPC matches no wave.
 */
export function waveForPreconstructed(all: PreconstructedNpc[]): WaveNumber | null {
  const npcs = all.filter((npc) => !npc.spawnTick);
  if (npcs.some((npc) => npc.type === "jaguar-warrior" || npc.type === "minotaur")) return null;
  const count = (type: PreconstructedNpc["type"]) => npcs.filter((npc) => npc.type === type).length;
  for (const [wave, composition] of Object.entries(WAVE_COMPOSITIONS)) {
    if ("sol" in composition) continue;
    if (composition.shaman === count("serpent-shaman") && composition.javelin === count("javelin-colossus")
      && composition.manticore === count("manticore") && composition.shockwave === count("shockwave-colossus"))
      return Number(wave) as WaveNumber;
  }
  return null;
}

/** The reinforcements that arrive during a wave. */
export function reinforcementsForWave(wave: WaveNumber | null): ImportedReinforcements {
  if (wave === null || wave === 12) return "none";
  return wave <= 3 ? "jaguar" : wave <= 6 ? "shaman-jaguar" : wave <= 9 ? "minotaur" : "minotaur-shaman";
}

// Perimeter tiles derived from osrs-colosseum's blockedTileRanges. Only the
// inaccessible tiles bordering an accessible tile are retained. Coordinates
// are translated from the solver into this region by (+10, +9).
const EDGE_BLOCKER_X_BY_Y: ReadonlyArray<readonly [number, readonly number[]]> = [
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
  [22, [41]],
  [23, [41]],
  [24, [10, 41]],
  [25, [10, 41]],
  [26, [10, 41]],
  [27, [10, 41]],
  [28, [41]],
  [29, [41]],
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
];

// osrs-colosseum relies on its canvas bounds behind these gate recesses. Put
// the closing tiles one step outside the visible inner edge so the notches are
// retained in this larger Region.
const OUTER_GATE_BLOCKERS = [
  { x: 23, y: 8 }, { x: 24, y: 8 },
  { x: 29, y: 8 }, { x: 30, y: 8 },
  { x: 23, y: 43 }, { x: 24, y: 43 },
  { x: 29, y: 43 }, { x: 30, y: 43 },
  { x: 9, y: 22 }, { x: 9, y: 23 },
  { x: 9, y: 28 }, { x: 9, y: 29 },
] as const;

export const COLOSSEUM_SPAWN_POINTS = [
  { x: 13, y: 28 },
  { x: 19, y: 26 },
  { x: 13, y: 23 },
  { x: 23, y: 23 },
  { x: 29, y: 23 },
  { x: 27, y: 18 },
  { x: 23, y: 29 },
  { x: 29, y: 29 },
  { x: 26, y: 33 },
  { x: 34, y: 25 },
  { x: 38, y: 23 },
  { x: 38, y: 28 },
] as const;

// spawns that lead to double souths
const SOUTH_SPAWN_1 = { x: 26, y: 33 } as const;
const SOUTH_SPAWN_2 = { x: 23, y: 29 } as const;
// All 16 observed arrivals were 66 ticks after the initial NPC_INFO spawn.
const REINFORCEMENT_DELAY_TICKS = 66;
/** From the acknowledged start to Sol Heredit's landing when his entrance plays. */
const ENTRANCE_TICKS = 11;
const FREMENNIK_ARCHER_SPAWN_TOP_LEFT = { x: 22, y: 21 } as const;
const FREMENNIK_ARCHER_SPAWN_SIZE = 7;
const REINFORCEMENT_COLUMNS = [25, 26, 27] as const;
const NORTH_REINFORCEMENT_Y = 12;
const SOUTH_REINFORCEMENT_Y = 40;
const ARENA_CENTRE = { x: 26, y: 28 } as const;
// NPCs never spawn within this many tiles of the player's previous tile while another spawn is free.
const SPAWN_EXCLUSION_DISTANCE = 4;

function shuffle<T>(values: readonly T[]): T[] {
  const shuffled = [...values];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Random.get() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function isWithinTiles(first: { x: number; y: number }, second: { x: number; y: number }, distance: number) {
  return Math.max(Math.abs(first.x - second.x), Math.abs(first.y - second.y)) <= distance;
}

function sameLocation(first: { x: number; y: number }, second: { x: number; y: number }) {
  return first.x === second.x && first.y === second.y;
}

function npcOrder(mob: Mob) {
  if (mob instanceof Manticore) return 0;
  if (mob instanceof SerpentShaman) return 1;
  if (mob instanceof JavelinColossus) return 2;
  if (mob instanceof ShockwaveColossus) return 3;
  return Number.MAX_SAFE_INTEGER;
}

/** Visual sandbox for the NPCs used by ordinary Colosseum waves. */
export class WavesRegion extends ColosseumRegion {
  private pendingMobs: Mob[] = [];
  private waveMobPool: Record<"shaman" | "javelin" | "manticore" | "shockwave", Mob[]> = {
    shaman: [], javelin: [], manticore: [], shockwave: [],
  };
  private selectedWave: WaveNumber;
  private fremennikWarbandPool: {
    archer: FremennikWarbandArcher;
    seer: FremennikWarbandSeer;
    berserker: FremennikWarbandBerserker;
  } | null = null;
  private reinforcementMobPool: { jaguar: Mob; minotaur: Mob; shaman: Mob } | null = null;
  private reinforcementTicks = 0;
  private reinforcementsSpawned = false;
  private wavePhase: "waiting" | "countdown" | "active" = "waiting";
  private waveStartRequested = false;
  private waveSpawnTicks = 0;
  private entrance = false;
  private spawnEligibilityPlayerLocation: { x: number; y: number } | null = null;
  private waveStateListeners = new Set<() => void>();
  private waveTick = 0;
  private preconstructedWave: PreconstructedWave | null = null;
  private importedReinforcements: ImportedReinforcements = "none";
  private keyedMobs = new Map<string, Mob>();
  /** A preconstructed wave's NPCs that have yet to join. */
  private scheduledNpcs: PreconstructedNpc[] = [];
  /** The invocations active in this wave. */
  invocations: Invocation[] = [];
  /** Up to two of the wave's NPCs to put on the south spawns, by type. The others then avoid both. */
  southSpawns: PreconstructedNpc["type"][] = [];
  clientEffects: ClientEffects = noClientEffects;

  // Tile (0, 0) is world tile (1798, 3132), which is not on a chunk boundary.
  override get chunkOrigin() {
    return { x: 2, y: 5 };
  }

  constructor(loadouts: Loadout[] = [colosseumLoadout]) {
    super(loadouts);
    this.selectedWave = colosseumSettings.getSnapshot().waveNumber as WaveNumber;
    const imported = decodeLosWaveUrl(new URL(window.location.href));
    this.usePreconstructedWave(imported && losWaveToPreconstructed(imported));
  }

  override getName() {
    return "Fortis Colosseum Waves";
  }

  override initialiseRegion() {
    const player = new ColosseumPlayer(this, this.preconstructedWave?.player ?? { x: 17, y: 24 });
    this.addPlayer(player);

    const mobOptions = {
      cooldown: 3,
    };
    this.waveMobPool = {
      shaman: Array.from({ length: 8 }, () => new WaveSerpentShaman(this, { x: 23, y: 30 }, mobOptions)),
      javelin: Array.from({ length: 8 }, () => new WaveJavelinColossus(this, { x: 20, y: 30 }, mobOptions)),
      manticore: Array.from({ length: 7 }, () => new WaveManticore(this, { x: 21, y: 24 }, mobOptions)),
      shockwave: Array.from({ length: 7 }, () => new WaveShockwaveColossus(this, { x: 29, y: 32 }, mobOptions)),
    };
    // Assign formation separately from combat type so an extra member can use any slot.
    // The spawn delay holds each of them still for one tick.
    this.fremennikWarbandPool = {
      berserker: new FremennikWarbandBerserker(this, { x: 23, y: 20 }, { cooldown: 3, spawnDelay: 2, positionPriority: ["north", "south"] }),
      seer: new FremennikWarbandSeer(this, { x: 24, y: 21 }, { cooldown: 4, spawnDelay: 2, positionPriority: ["east", "south"] }),
      archer: new FremennikWarbandArcher(this, { x: 22, y: 21 }, { cooldown: 5, spawnDelay: 2, positionPriority: ["west", "south"] }),
    };
    this.reinforcementMobPool = {
      jaguar: new WaveJaguarWarrior(this, { x: 25, y: 12 }, mobOptions),
      minotaur: new WaveMinotaur(this, { x: 25, y: 12 }, mobOptions),
      shaman: new WaveSerpentShaman(this, { x: 25, y: 12 }, mobOptions),
    };
    this.pendingMobs = [
      ...this.waveMobPool.shaman,
      ...this.waveMobPool.javelin,
      ...this.waveMobPool.manticore,
      ...this.waveMobPool.shockwave,
      ...Object.values(this.fremennikWarbandPool),
      ...Object.values(this.reinforcementMobPool),
    ];

    // A 3x3 NPC is anchored at its southwest tile, one tile southwest of
    // each pillar's centre coordinate.
    this.addEntity(new LineOfSightPillar3x3(this, { x: 18, y: 19 }));
    this.addEntity(new LineOfSightPillar3x3(this, { x: 33, y: 19 }));
    this.addEntity(new LineOfSightPillar3x3(this, { x: 18, y: 34 }));
    this.addEntity(new LineOfSightPillar3x3(this, { x: 33, y: 34 }));

    EDGE_BLOCKER_X_BY_Y.forEach(([y, xs]) => {
      xs.forEach((x) => this.addEntity(new LineOfSightPillar1x1(this, { x, y })));
    });
    OUTER_GATE_BLOCKERS.forEach((location) => {
      this.addEntity(new LineOfSightPillar1x1(this, { ...location }));
    });

    // osrs-colosseum's canonical B5 tile is [7, 15], translated by (+10, +9).
    this.addEntity(new TileMarker(this, { x: 17, y: 24 }, "#00FF00", 1, false));

    if (Settings.use3dView) {
      this.addEntity(new ColosseumScene(this, { x: 0, y: 0 }));
    }

    return { player };
  }

  override reset(startWorld = true) {
    this.wavePhase = "waiting";
    this.waveStartRequested = false;
    this.waveSpawnTicks = 0;
    this.entrance = false;
    this.spawnEligibilityPlayerLocation = null;
    this.reinforcementMobPool = null;
    this.fremennikWarbandPool = null;
    this.reinforcementTicks = 0;
    this.reinforcementsSpawned = false;
    this.scheduledNpcs = [];
    this.waveTick = 0;
    this.pendingMobs = [];
    const reset = super.reset(false);
    // The modal owns the wave-start gate. Keep the world live so the player
    // can move during the five ticks between modal close and NPC placement.
    this.world.getReadyTimer = 0;
    reset.player.frozen = 2;
    Viewport.viewport.rotateEast();
    this.notifyWaveStateChanged();
    if (startWorld) this.world.startTicking();
    return reset;
  }

  /** Sol Heredit's wave can open with his entrance, in which he leaves his seat before he lands. */
  requestWaveStart(entrance = false) {
    if (this.wavePhase !== "waiting") return;
    this.waveStartRequested = true;
    this.entrance = entrance && !this.preconstructedWave && "sol" in WAVE_COMPOSITIONS[this.selectedWave];
  }

  /** Ticks until Sol Heredit lands while his entrance plays, else 0. */
  get entranceTicks() {
    return this.entrance && this.wavePhase === "countdown" ? this.waveSpawnTicks : 0;
  }

  /** Land Sol Heredit on the next tick instead. */
  skipEntrance() {
    if (!this.entranceTicks) return;
    this.waveSpawnTicks = 1;
    this.entrance = false;
  }

  /** Practise Sol Heredit from the start of one of his phases, counted from 0. */
  skipToSolPhase(phase: number) {
    const sol = [...this.mobs, ...this.newMobs].find((mob) => mob instanceof SolHeredit) as SolHeredit | undefined;
    if (!sol || sol.isDying() || !PHASE_TRANSITION_POINTS[phase]) return;
    if (!sol.skipToPhase(phase)) return;
    this.clientEffects.clearSolPools();
    this.invocations.forEach((invocation) => invocation.enemyReset(sol));
  }

  readonly isPreconstructedWave = () => this.preconstructedWave !== null;

  readonly subscribeWaveState = (listener: () => void) => {
    this.waveStateListeners.add(listener);
    return () => this.waveStateListeners.delete(listener);
  };

  readonly isWaveStartModalOpen = () => this.wavePhase === "waiting";

  readonly getSelectedWave = () => this.selectedWave;

  readonly getWaveTick = () => this.waveTick;

  readonly getImportedReinforcements = () => this.importedReinforcements;

  importPreconstructedWave(wave: PreconstructedWave) {
    this.usePreconstructedWave(wave);
    this.reset();
  }

  /** Start this wave instead of the selected one, with its own reinforcements or those of the wave it opens. */
  protected usePreconstructedWave(wave: PreconstructedWave | null) {
    this.preconstructedWave = wave;
    // Only a wave-start layout matches a wave. A mid-fight snapshot gets none unless chosen.
    this.importedReinforcements = !wave ? "none"
      : wave.reinforcements ?? (wave.countdown ? reinforcementsForWave(waveForPreconstructed(wave.npcs)) : "none");
  }

  /** Whether the running wave still has NPCs to come at ticks it set for them. */
  get awaitingSpawns() {
    return this.wavePhase === "active" && this.scheduledNpcs.length > 0;
  }

  /** The living NPC a preconstructed wave gave this key. */
  preconstructedMob(key: string): Mob | undefined {
    const mob = this.keyedMobs.get(key);
    return mob?.isDying() ? undefined : mob;
  }

  setImportedReinforcements(reinforcements: ImportedReinforcements) {
    if (this.wavePhase !== "waiting" || !this.preconstructedWave) return;
    this.importedReinforcements = reinforcements;
    this.notifyWaveStateChanged();
  }

  /** Choose the next wave's invocations. They act from the start of the wave. */
  setInvocations(tiers: InvocationTiers) {
    if (this.wavePhase !== "waiting") return;
    this.invocations = [];
    for (const name of Object.keys(INVOCATIONS) as InvocationName[]) {
      const { type: InvocationType, varbit } = INVOCATIONS[name] as { type: new (region: WavesRegion, tier: number) => Invocation; varbit?: number };
      const tier = tiers[name] ?? 0;
      if (tier > 0) this.invocations.push(new InvocationType(this, tier));
      if (varbit !== undefined) this.clientEffects.varbit(varbit, tier);
    }
    // A wave without Doom must not show the last wave's stacks.
    if (!tiers.doom) this.clientEffects.varbit(9801, 0);
  }

  setSelectedWave(wave: WaveNumber) {
    if (this.wavePhase !== "waiting" || wave === this.selectedWave) return;
    this.selectedWave = wave;
    colosseumSettings.set({ waveNumber: wave });
    this.notifyWaveStateChanged();
  }

  override postTick() {
    const wasActive = this.wavePhase === "active";
    this.advanceWave();
    if (this.wavePhase !== "active") return;
    this.invocations.forEach((invocation) => wasActive ? invocation.tick() : invocation.waveStarted());
  }

  private advanceWave() {
    if (this.wavePhase === "waiting" && this.waveStartRequested) {
      const countdown = () => {
        // postTick is a server-tick boundary: close the modal here, then count
        // five complete ticks before placing the NPCs into the Region.
        this.wavePhase = "countdown";
        this.waveStartRequested = false;
        this.waveSpawnTicks = this.entrance ? ENTRANCE_TICKS : 5;
        if (this.entrance) this.clientEffects.entrance(ENTRANCE_TICKS);
        SoundCache.play(new Sound(cacheSound(COLOSSEUM_ASSETS.sounds.waveStartAcknowledged.id), 0.1));
        this.notifyWaveStateChanged();
      };
      if (this.preconstructedWave) {
        this.waveStartRequested = false;
        if (this.preconstructedWave.countdown) {
          // delayed start
          countdown();
          return;
        }
        // instant start
        this.waveSpawnTicks = 0;
        this.wavePhase = "countdown";
        this.notifyWaveStateChanged();
        return;
      }
      countdown();
      return;
    }

    // The player can walk while the wave start modal is open.
    if (this.wavePhase === "waiting") return;

    if (this.wavePhase === "active") {
      if (!this.reinforcementsSpawned) {
        this.reinforcementTicks--;
        if (this.reinforcementTicks === 1) this.spawnEligibilityPlayerLocation = { ...this.players[0].location };
        if (this.reinforcementTicks <= 0) this.spawnReinforcements();
      }
      this.waveTick++;
      this.spawnScheduledNpcs();
      this.notifyWaveStateChanged();
      return;
    }

    if (this.wavePhase !== "countdown") return;
    this.waveSpawnTicks--;
    if (this.waveSpawnTicks === 1) {
      this.spawnEligibilityPlayerLocation = { ...this.players[0].location };
    }
    if (this.waveSpawnTicks > 0) {
      if (this.entrance) this.advanceEntrance();
      return;
    }

    const player = this.players[0];
    const aggressive = colosseumSettings.getSnapshot().npcsAggressive;

    if (this.preconstructedWave) {
      this.spawnPreconstructedWave(this.players[0], this.preconstructedWave);
      return;
    }

    const composition = WAVE_COMPOSITIONS[this.selectedWave];
    if ("sol" in composition) {
      this.enterSolArena(player);
      player.frozen = 0;
      spawnSol(this, player);
      this.reinforcementsSpawned = true;
      this.wavePhase = "active";
      this.pendingMobs = [];
      return;
    }
    const waveMobs = [
      ...this.waveMobPool.shaman.slice(0, composition.shaman),
      ...this.waveMobPool.javelin.slice(0, composition.javelin),
      ...this.waveMobPool.manticore.slice(0, composition.manticore),
      ...this.waveMobPool.shockwave.slice(0, composition.shockwave),
    ];

    const randomizedMobs = shuffle(waveMobs);
    const eligibilityPlayerLocation = this.spawnEligibilityPlayerLocation ?? player.location;
    const eligibleSpawns = COLOSSEUM_SPAWN_POINTS.filter(
      (spawn) => !isWithinTiles(spawn, eligibilityPlayerLocation, SPAWN_EXCLUSION_DISTANCE),
    );
    const forceDoubleSouth = colosseumSettings.getSnapshot().forceDoubleSouth;
    const southSpawns = [SOUTH_SPAWN_1, SOUTH_SPAWN_2];
    const southMobs = this.takeSouthMobs(randomizedMobs);
    randomizedMobs.unshift(...southMobs);
    const forcedSpawns = southMobs.length
      ? shuffle(southSpawns).slice(0, southMobs.length)
      : forceDoubleSouth ? southSpawns.slice(0, randomizedMobs.length) : [];
    const reservedSpawns = southMobs.length ? southSpawns : forcedSpawns;
    const remainingSpawns = shuffle(eligibleSpawns.filter(
      (spawn) => !reservedSpawns.some((reserved) => sameLocation(spawn, reserved)),
    ));
    const allocatedSpawns = [...forcedSpawns, ...remainingSpawns];
    if (allocatedSpawns.length < randomizedMobs.length) {
      throw new Error("Not enough eligible Colosseum spawn points for this wave");
    }

    randomizedMobs.forEach((mob, index) => mob.setLocation(allocatedSpawns[index]));

    // NPC_INFO.id in osrs-colosseum defines server processing order. Location
    // allocation is random, but insertion into the Region must retain it.
    randomizedMobs.sort((first, second) => npcOrder(first) - npcOrder(second));
    this.spawnFremennikWarband(player, aggressive);
    randomizedMobs.forEach((mob) => {
      if (aggressive) mob.setAggro(player);
      this.addMob(mob);
      if (mob instanceof SerpentShaman) mob.playAnimation(SerpentShamanAnimations.Spawn);
    });
    this.pendingMobs = [];
    this.spawnEligibilityPlayerLocation = null;
    this.wavePhase = "active";
    this.reinforcementTicks = REINFORCEMENT_DELAY_TICKS;
  }

  private enterSolArena(player: Player) {
    player.setLocation({ x: 27, y: 29 });
    player.moveTo(27, 29);
  }

  // The recorded entrance refuses movement for its last four ticks and moves the player two ticks before Sol lands.
  private advanceEntrance() {
    const player = this.players[0];
    if (this.waveSpawnTicks === 5) {
      player.moveTo(player.location.x, player.location.y);
      player.freeze(this.waveSpawnTicks + 1);
    }
    if (this.waveSpawnTicks === 2) this.enterSolArena(player);
    this.clientEffects.entrance(this.waveSpawnTicks);
  }

  /** Remove the NPCs chosen for the south spawns from the wave's and return them. */
  private takeSouthMobs(mobs: Mob[]): Mob[] {
    const pools: Partial<Record<PreconstructedNpc["type"], Mob[]>> = {
      "serpent-shaman": this.waveMobPool.shaman,
      "javelin-colossus": this.waveMobPool.javelin,
      manticore: this.waveMobPool.manticore,
      "shockwave-colossus": this.waveMobPool.shockwave,
    };
    return this.southSpawns.slice(0, 2).flatMap((type) => {
      const index = mobs.findIndex((mob) => pools[type]?.includes(mob));
      return index < 0 ? [] : mobs.splice(index, 1);
    });
  }

  protected override async preloadEncounter() {
    await Promise.all(this.pendingMobs.map((mob) => mob.preload()));
  }

  private notifyWaveStateChanged() {
    this.waveStateListeners.forEach((listener) => listener());
  }

  private spawnReinforcements() {
    const pool = this.reinforcementMobPool;
    if (!pool) return;

    let reinforcements: Mob[];
    switch (this.preconstructedWave ? this.importedReinforcements : reinforcementsForWave(this.selectedWave)) {
      case "jaguar": reinforcements = [pool.jaguar]; break;
      case "shaman-jaguar": reinforcements = [pool.jaguar, pool.shaman]; break;
      case "minotaur": reinforcements = [pool.minotaur]; break;
      case "minotaur-shaman": reinforcements = [pool.minotaur, pool.shaman]; break;
      default:
        this.reinforcementsSpawned = true;
        return;
    }

    this.placeReinforcements(reinforcements);
    const player = this.players[0];
    const aggressive = colosseumSettings.getSnapshot().npcsAggressive;
    reinforcements.forEach((mob) => {
      if (aggressive) mob.setAggro(player);
      this.addMob(mob);
      this.playArrival(mob);
    });
    this.reinforcementsSpawned = true;
  }

  /** Put reinforcements at the gate away from the player, in random columns. */
  private placeReinforcements(reinforcements: Mob[]) {
    const eligibilityPlayerLocation = this.spawnEligibilityPlayerLocation ?? this.players[0].location;
    const y = eligibilityPlayerLocation.y <= 26 ? NORTH_REINFORCEMENT_Y : SOUTH_REINFORCEMENT_Y;
    const freeSpawns = shuffle(REINFORCEMENT_COLUMNS.map((x) => ({ x, y })))
      .filter((spawn) => !isWithinTiles(spawn, eligibilityPlayerLocation, SPAWN_EXCLUSION_DISTANCE));
    // The Jaguar or Minotaur picks first and acts first. With no free column it
    // takes the first one, and a Shaman goes to the arena centre.
    reinforcements.forEach((mob) => {
      mob.setLocation(freeSpawns.shift()
        ?? (mob instanceof SerpentShaman ? ARENA_CENTRE : { x: REINFORCEMENT_COLUMNS[0], y }));
    });
    this.spawnEligibilityPlayerLocation = null;
  }

  private playArrival(mob: Mob) {
    if (mob instanceof Minotaur) mob.playAnimation(MinotaurAnimations.Spawn);
    if (mob instanceof JaguarWarrior) mob.playAnimation(JaguarWarriorAnimations.Spawn);
    if (mob instanceof SerpentShaman) mob.playAnimation(SerpentShamanAnimations.Spawn);
  }

  /** Bring in a preconstructed wave's NPCs due this tick, as reinforcements join but on their own tiles unless it says otherwise. */
  private spawnScheduledNpcs() {
    const due = this.scheduledNpcs.filter((npc) => npc.spawnTick! <= this.waveTick);
    this.scheduledNpcs = this.scheduledNpcs.filter((npc) => !due.includes(npc));
    const random = this.preconstructedWave?.randomReinforcements;
    // Shamans pick and act last, as in a wave's own reinforcements.
    if (random) due.sort((first, second) => Number(first.type === "serpent-shaman") - Number(second.type === "serpent-shaman"));
    const mobs = due.map((npc) => this.createPreconstructedMob(npc, true));
    if (random && mobs.length) this.placeReinforcements(mobs);
    if (random && this.scheduledNpcs.some((npc) => npc.spawnTick === this.waveTick + 1))
      this.spawnEligibilityPlayerLocation = { ...this.players[0].location };
    mobs.forEach((mob) => {
      if (!this.preconstructedWave?.passive) mob.setAggro(this.players[0]);
      this.addMob(mob);
      this.playArrival(mob);
    });
  }

  /** The warband's archer spawns here and the others around it. */
  randomArcherSpawn() {
    return {
      x: FREMENNIK_ARCHER_SPAWN_TOP_LEFT.x + Math.floor(Random.get() * FREMENNIK_ARCHER_SPAWN_SIZE),
      y: FREMENNIK_ARCHER_SPAWN_TOP_LEFT.y + Math.floor(Random.get() * FREMENNIK_ARCHER_SPAWN_SIZE),
    };
  }

  private spawnFremennikWarband(player: Player, aggressive: boolean) {
    const pool = this.fremennikWarbandPool;
    if (!pool) return;

    const archerLocation = this.randomArcherSpawn();
    pool.archer.setLocation(archerLocation);
    pool.seer.setLocation({ x: archerLocation.x + 2, y: archerLocation.y });
    pool.berserker.setLocation({ x: archerLocation.x + 1, y: archerLocation.y - 1 });

    const quartet = this.invocations.find((invocation) => invocation instanceof Quartet) as Quartet | undefined;
    const extra = quartet ? [quartet.createMember(archerLocation)] : [];
    // This is also their observed server-index order. Their attack phases are
    // independently fixed at spawn +3, +4 and +5 ticks.
    [pool.berserker, pool.archer, ...extra, pool.seer].forEach((mob) => {
      if (aggressive) mob.setAggro(player);
      this.addMob(mob);
      mob.playAnimation(FremennikWarbandAnimations.Spawn);
    });
  }

  private spawnPreconstructedWave(player: Player, wave: PreconstructedWave) {
    this.keyedMobs.clear();
    this.scheduledNpcs = wave.npcs.filter((npc) => npc.spawnTick);
    const waveMobs = wave.npcs.filter((npc) => !npc.spawnTick).map((npc) => this.createPreconstructedMob(npc, wave.countdown));
    waveMobs.forEach((mob) => {
      if (!wave.passive) mob.setAggro(player);
      this.addMob(mob);
    });
    this.wavePhase = "active";
    const spawnImportedReinforcements = this.importedReinforcements !== "none";
    this.reinforcementsSpawned = !spawnImportedReinforcements;
    this.reinforcementTicks = spawnImportedReinforcements ? REINFORCEMENT_DELAY_TICKS : 0;
    if (wave.countdown && wave.fremenniks !== false) this.spawnFremennikWarband(player, true);
  }

  private createPreconstructedMob(npc: PreconstructedNpc, fromWaveStart: boolean): Mob {
    const location = { x: npc.x, y: npc.y };
    const options = { cooldown: fromWaveStart ? 3 : 0 };
    let mob: Mob;
    switch (npc.type) {
      case "serpent-shaman": mob = fromWaveStart ? new WaveSerpentShaman(this, location, options) : new SerpentShaman(this, location, options); break;
      case "javelin-colossus": mob = fromWaveStart ? new WaveJavelinColossus(this, location, options) : new JavelinColossus(this, location, options); break;
      case "jaguar-warrior": mob = fromWaveStart ? new WaveJaguarWarrior(this, location, options) : new JaguarWarrior(this, location, options); break;
      case "manticore": mob = fromWaveStart ? new WaveManticore(this, location, options) : new Manticore(this, location, options); break;
      case "minotaur": mob = fromWaveStart ? new WaveMinotaur(this, location, options) : new Minotaur(this, location, options); break;
      case "shockwave-colossus": mob = fromWaveStart ? new WaveShockwaveColossus(this, location, options) : new ShockwaveColossus(this, location, options); break;
      default: throw new Error(`Unknown preconstructed NPC: ${npc.type}`);
    }
    const first = this.preconstructedWave?.manticoreFirst;
    if (mob instanceof Manticore && first && (npc.attackPattern ?? "u") === "u") {
      // Only the order is known in advance. It charges when it otherwise would.
      const delay = mob.attackDelay;
      mob.setAttackPattern("u" + first);
      mob.attackDelay = delay;
    } else if (mob instanceof Manticore && npc.attackPattern) mob.setAttackPattern(npc.attackPattern);
    if (npc.hp !== undefined) mob.currentStats.hitpoint = npc.hp;
    if (npc.key !== undefined) this.keyedMobs.set(npc.key, mob);
    return mob;
  }
}
