import { Coordinates, Mob, MobExtra, MobSpec, ReplayData, TapeEntry } from "./types";
import { blockedTileRanges, DELAY_FIRST_ATTACK_TICKS, MANTICORE, MANTICORE_ATTACKS, MANTICORE_CHARGE_TIME, MANTICORE_DELAY, MANTICORE_PATTERNS, MINOTAUR, MINOTAUR_HEAL_COLOR, MINOTAUR_HEAL_RANGE, MM3_PATTERNS, MODE_PLAYER, NPC_INFO, NPC_TYPES, NpcType, STANDARD_PATTERNS } from "./constants";

import { canBounce, getCenterTile } from "./venator";
import { drawPlayback, drawSetup } from "./overlay";
import type { Playback } from "./overlay";
import { getArena } from "../../src/solver/arena";
import { fromLosPoint, toLosPoint } from "../../src/solver/losUrl";
import { computeReplayBounds, convertMobSpecToMob, copyQ, decodeURL, encodeCoordinate, extendBounds, getMobSpec, getReplayURL, getSpawnUrl, record } from "./utils";

const PILLAR_COORDS = [
  [8, 10],
  [23, 10],
  [8, 25],
  [23, 25],
];

const SPAWNS: Coordinates[] = [
  [3, 19],
  [9, 17],
  [3, 14],
  [13, 14],
  [19, 14],
  [17, 9],
  [13, 20],
  [19, 20],
  [16, 24],
  [24, 16],
  [28, 14],
  [28, 19],
];
const B5_ORIGIN_TILE: Coordinates = [7, 15];

const MAX_EXPORT_LENGTH = 128;
export const TILE_SIZE = 20;
export const MAP_WIDTH = 34;
const MAP_HEIGHT = 34;
// Max range tested for venator LOS (note that this is a post-filter over the venator geometry rules)
const VENATOR_LOS_RANGE = 10;
export const TICKER_WIDTH = 9;
const TICKER_START_X = MAP_WIDTH * TILE_SIZE;
const CANVAS_WIDTH = TICKER_START_X + TICKER_WIDTH * TILE_SIZE;
const CANVAS_HEIGHT = TILE_SIZE * MAP_HEIGHT;

const CHECKER = true;

export const MAX_ITEMS = 8;

/** What a click on the board edits: the starting layout, end positions, floor items, or which NPC is red-x'd. */
export type Tool = "start" | "goal" | "item" | "redx";

export class LineOfSight {
  tool: Tool = "start";
  /** Floor items that can be clicked to red-x. */
  items: Coordinates[] = [];
  /** Tiles NPCs should end on. Those without an entry may end anywhere. */
  goals = new Map<Mob, Coordinates>();
  goalPlayer: Coordinates | null = null;
  /** A solve being shown in place of the layout. */
  playback: Playback | null = null;
  playbackTick = 0;
  /** The NPC being attacked: it does not move while the player is under it. Others wander randomly. */
  redX: Mob | null = null;
  /**
   * Tiles NPCs and the player currently block, or null before the first tick. Blocking outlives
   * the tick: running through an NPC unblocks its tiles, and it only blocks them
   * again when it next tries to move. Others can step in meanwhile, which stacks them.
   */
  private clip: Set<number> | null = null;
  private lastPlayer: Coordinates | null = null;
  private playbackTimer: ReturnType<typeof setTimeout> | null = null;
  private draggingGoal: { target: Mob | "player"; offset: Coordinates } | null = null;
  onNotice: (message: string) => void = () => {};

  /**
   * Current selection mode.
   */
  mode: NpcType = NPC_TYPES.PLAYER;
  // only used for manticore at the moment
  modeExtra: MobExtra = null;

  /**
   * The location of the actual cursor.
   */
  cursorLocation: Coordinates | null = null;
  /**
   * The location of the player.
   */
  selected: Coordinates = [...B5_ORIGIN_TILE];
  stepStartPosition: Coordinates | null = null;
  mousedOverNpc: number | null = null;

  mobs: Mob[] = [];
  // tape for mobs
  tape: TapeEntry[] = [];
  playerTape: Coordinates[] = [];
  tapeSelectionRange: number[] | null = null; // tape selection, [start, end. TODO remove

  tickCount = 0;

  // Visualisation settings
  showSpawns = true;
  showPlayerLoS = true;
  fromWaveStart: boolean = false;
  mantimayhem3: boolean = false;
  showVenatorBounce: boolean = false;

  replay: Coordinates[] | null = null;
  replayTick: number | null = null;
  replayAuto: ReturnType<typeof setTimeout> | null = null;

  draggingNpcIndex: number | null = null;
  draggingNpcOffset: Coordinates | null = null;

  manticoreTicksRemaining: { [mobIndex: number]: number } = {};

  mapElement: HTMLCanvasElement | null = null;
  ctx: CanvasRenderingContext2D | null = null;
  subscribers: VoidFunction[] = [];
  
  images: (HTMLImageElement | null)[] = [];
  
  hasLoadedSpawns = false;

  public initDOM(mapElement: HTMLCanvasElement) {
    this.mapElement = mapElement;
    this.ctx = mapElement.getContext('2d')!;
    this.mapElement.width = CANVAS_WIDTH;
    this.mapElement.height = CANVAS_HEIGHT;
    this.loadSpawns();
    this.drawWave();

    // Preload images
    Object.values(NPC_INFO).forEach(({ img }, i) => {
      if (img.length === 0) {
        return null;
      }
      const image = new Image();
      image.src = img;
      image.onload = () => {
        this.images[i] = image;
        this.drawWave();
      };
    });
  }

  private doAutoTick() {
    if (!this.replayAuto) {
      return;
    }
    this.step();
    this.drawWave();
  }

  public toggleAutoReplay() {
    if (this.playback) {
      this.setPlaying(!this.playbackTimer);
      return;
    }
    if (this.replayAuto) {
      clearTimeout(this.replayAuto);
      this.replayAuto = null;
    } else {
      this.replayAuto = setTimeout(() => this.doAutoTick(), 600);
    }
    this.updateUi();
  }

  public exportReplay() {
    if (!this.mapElement) {
      return;
    }
    const { playerPositions, mobSpecs } = this.getReplayData();
    const rawBounds = computeReplayBounds({ playerPositions, mobSpecs }, NPC_INFO);
    const bounds = extendBounds(rawBounds, 4, MAP_WIDTH, MAP_HEIGHT); // extend visible area by 4 tiles
    const playAreaWidth = (bounds.maxX - bounds.minX + 1) * TILE_SIZE;
    const playAreaHeight = (bounds.maxY - bounds.minY + 1) * TILE_SIZE;

    const sourceContext = this.mapElement.getContext('2d')!;
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = playAreaWidth + TICKER_WIDTH * TILE_SIZE;
    exportCanvas.height = playAreaHeight;

    this.reset();
    this.mobs = mobSpecs.map(convertMobSpecToMob);
    this.replay = playerPositions;
    this.replayTick = 0;
    this.selected = this.replay[0];

    record(exportCanvas, () => {
      if (this.replayTick === null || !this.replay) {
        return true;
      }
      if (this.replayTick >= this.replay.length) {
        // need to draw the wave one more time to be included in the video
        this.drawWave();
        return true;
      }
      this.step(true);
      // copy relevant play area to exportCanvas
      const imageContent = sourceContext.getImageData(bounds.minX * TILE_SIZE, bounds.minY * TILE_SIZE, playAreaWidth, playAreaHeight);
      exportCanvas.getContext('2d')?.putImageData(imageContent, 0, 0);
      // copy ticker to exportCanvas
      const tickerContent = sourceContext.getImageData(TICKER_START_X, 0, TICKER_WIDTH * TILE_SIZE, CANVAS_HEIGHT);
      exportCanvas.getContext('2d')?.putImageData(tickerContent, playAreaWidth, 0);
      return false;
    }, () => {
        this.replay = null;
        this.replayTick = null;
        this.reset();
        // Would be nice to set the state back to the original here.
    });
  }

  public showPlayback(playback: Playback) {
    this.stopReplay();
    this.playback = null;
    this.reset();
    this.stepStartPosition = null;
    this.playback = playback;
    this.simulatePlayback(0);
    this.setPlaying(true);
    this.drawWave();
  }

  /** Put the board where `tick` ticks of the solve lead, by playing them. */
  private simulatePlayback(tick: number) {
    const { frames } = this.playback!;
    this.restoreLayout();
    const place = ({ x, y }: { x: number; y: number }) => (this.selected = [x, y]);
    place(frames[0].player);
    for (let t = 1; t <= tick; t++) {
      const { player, action, via } = frames[t];
      if (action?.type === "attack") this.redX = this.mobs[action.mob];
      this.simulateTick(action ? action.type !== "walk" : undefined);
      place(player);
      this.movePlayer(via);
    }
    this.playbackTick = tick;
  }

  public stopPlayback() {
    this.setPlaying(false);
    if (this.playback) {
      const { x, y } = this.playback.frames[0].player;
      this.playback = null;
      this.restoreLayout();
      this.selected = [x, y];
    }
    this.playbackTick = 0;
    this.drawWave();
  }

  public seekPlayback(tick: number) {
    if (!this.playback) return;
    this.setPlaying(false);
    this.simulatePlayback(Math.max(0, Math.min(this.playback.frames.length - 1, tick)));
    this.drawWave();
  }

  private setPlaying(playing: boolean) {
    if (this.playbackTimer) clearTimeout(this.playbackTimer);
    this.playbackTimer = null;
    if (playing && this.playback) {
      const { length } = this.playback.frames;
      // Dwell on the end before starting over.
      const wait = this.playbackTick === length - 1 ? 1800 : 600;
      this.playbackTimer = setTimeout(() => {
        this.simulatePlayback((this.playbackTick + 1) % length);
        this.setPlaying(true);
        this.drawWave();
      }, wait);
    }
    this.updateUi();
  }

  public setTool(tool: Tool) {
    this.stopPlayback();
    // Red-x'ing is something you do part way through.
    if (tool !== "redx") this.reset();
    this.tool = tool;
    this.mode = MODE_PLAYER;
    this.drawWave();
  }

  /** Replace the whole layout, for example with one from a link. */
  public load(mobs: Mob[], player: Coordinates | null, fromWaveStart = false) {
    this.stopPlayback();
    this.stopReplay();
    this.mobs = mobs;
    this.sortMobs();
    this.redX = null;
    this.goals.clear();
    this.goalPlayer = null;
    this.items = [];
    this.tool = "start";
    this.mode = MODE_PLAYER;
    this.stepStartPosition = null;
    this.selected = player ? [...player] : [...B5_ORIGIN_TILE];
    this.fromWaveStart = fromWaveStart;
    this.reset();
  }

  public clearItems() {
    this.stopPlayback();
    this.items = [];
    this.drawWave();
  }

  public clearGoals() {
    this.stopPlayback();
    this.goals.clear();
    this.goalPlayer = null;
    this.drawWave();
  }

  /** The board tile under a pointer, however large the canvas is shown. */
  private tileAt(e: React.MouseEvent): Coordinates {
    const { width } = this.mapElement!.getBoundingClientRect();
    const scale = CANVAS_WIDTH / (width || CANVAS_WIDTH) / TILE_SIZE;
    return [Math.floor(e.nativeEvent.offsetX * scale), Math.floor(e.nativeEvent.offsetY * scale)];
  }

  private mobAt(x: number, y: number, at: (mob: Mob) => Coordinates | undefined) {
    return this.mobs.find((mob) => {
      const tile = at(mob);
      return tile && this.doesCollide(x, y, 1, tile[0], tile[1], NPC_INFO[mob[2]].size);
    });
  }

  private toggleItem([x, y]: Coordinates) {
    const index = this.items.findIndex((item) => item[0] === x && item[1] === y);
    if (index >= 0) this.items.splice(index, 1);
    else if (this.isPillar(x, y)) this.onNotice("Items can only go on floor tiles.");
    else if (this.items.length >= MAX_ITEMS) this.onNotice(`At most ${MAX_ITEMS} items.`);
    else this.items.push([x, y]);
  }

  /** Pick up an end position, or make one from where the NPC or player starts. */
  private grabGoal([x, y]: Coordinates) {
    const onPlayer = (tile: Coordinates | null) => !!tile && tile[0] === x && tile[1] === y;
    const placed = this.mobAt(x, y, (mob) => this.goals.get(mob));
    if (onPlayer(this.goalPlayer)) this.draggingGoal = { target: "player", offset: [0, 0] };
    else if (placed) {
      const [gx, gy] = this.goals.get(placed)!;
      this.draggingGoal = { target: placed, offset: [x - gx, y - gy] };
    } else if (!this.goalPlayer && onPlayer(this.selected)) {
      this.draggingGoal = { target: "player", offset: [0, 0] };
      this.goalPlayer = [x, y];
    } else {
      const mob = this.mobAt(x, y, (m) => (this.goals.has(m) ? undefined : [m[0], m[1]]));
      if (!mob) return;
      this.goals.set(mob, [mob[0], mob[1]]);
      this.draggingGoal = { target: mob, offset: [x - mob[0], y - mob[1]] };
    }
  }

  /**
   * Subscribe to changes in the state exposed by this LOS instance.
   */
  public subscribe(callback: VoidFunction) {
    this.subscribers.push(callback);
  }

  /**
   * Subscribe to changes in the state exposed by this LOS instance.
   */
  public unsubscribe(callback: VoidFunction) {
    this.subscribers = this.subscribers.filter((c) => c !== callback);
  }

  private onUpdateSubscribers() {
    this.subscribers.forEach((callback) => callback());
  }

  public setFromWaveStart = (val: boolean) => {
    this.fromWaveStart = val;
    this.onUpdateSubscribers();
  };

  public setMantimayhem3 = (val: boolean) => {
    this.mantimayhem3 = val;
    this.onUpdateSubscribers();
  };

  public setShowVenatorBounce = (show: boolean) => {
    this.showVenatorBounce = show;
    this.onUpdateSubscribers();
  };
  
  private updateUi() {
    // currently, we always fire subscriber events
    this.onUpdateSubscribers();
  }

  private _lastUiState: any = null;
  public getUiState() {
    const uiState = {
      mantimayhem3: this.mantimayhem3,
      fromWaveStart: this.fromWaveStart,
      isReplaying: !!this.replayAuto,
      hasReplay: !!this.replay && this.replayTick !== null && !!this.replay[this.replayTick],
      replayLength: this.replay?.length ?? null,
      playbackLength: this.playback ? this.playback.frames.length - 1 : null,
      playbackTick: this.playbackTick,
      isPlaying: !!this.playbackTimer,
      tool: this.tool,
      // Changes whenever a solve of the previous layout would no longer apply.
      layout: JSON.stringify([
        this.mobs.map((mob) => [mob[3], mob[4], mob[2], mob[7] ?? null, this.goals.get(mob) ?? null]),
        this.stepStartPosition ?? this.selected,
        this.goalPlayer,
        this.items,
        this.fromWaveStart,
      ]),
      hasNpcs: this.mobs.length > 0,
      canSaveReplay: !this.playback && !this.replayAuto && this.tape.length > 0 && this.tape.length <= 32,
      replayTick: this.replayTick ?? 0
    }
    // check if any UI state has changed
    if (!this._lastUiState || Object.entries(uiState).some(([k, v]) => this._lastUiState[k] !== v)) {
      this._lastUiState = uiState;
      return uiState;
    }
    return this._lastUiState;
  }

  public handleKeyDown(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.keyCode === 38 || e.keyCode === 40) e.preventDefault();
    switch (e.keyCode) {
      case 38:
        this.step(true);
        break;
      case 40:
        this.reset();
        break;
    }
  };

  public onCanvasMouseDown(e: React.MouseEvent) {
    const [x, y] = this.tileAt(e);
    var selectedNpcIndex = null;
    if (this.playback) {
      if (x >= MAP_WIDTH) this.seekPlayback(y + 1);
      else this.stopPlayback();
      return;
    }
    if (this.tool !== "start" && x < MAP_WIDTH) {
      if (this.tool === "item") this.toggleItem([x, y]);
      else if (this.tool === "goal") this.grabGoal([x, y]);
      else {
        const mob = this.mobAt(x, y, (m) => [m[0], m[1]]);
        this.redX = !mob || mob === this.redX ? null : mob;
      }
      this.drawWave();
      return;
    }
    if (x < MAP_WIDTH) {
      if (this.replay) {
        this.stopReplay();
      }
      for (var i = 0; i < this.mobs.length; i++) {
        if (this.doesCollide(x, y, 1, this.mobs[i][0], this.mobs[i][1], NPC_INFO[this.mobs[i][2]].size)) {
          selectedNpcIndex = i;
          break;
        }
      }
      if (selectedNpcIndex === null) {
        if (this.mode === MODE_PLAYER) {
          // move player
          this.selected = [x, y];
        }
        this.cursorLocation = [x, y];
      } else {
        // start drag
        this.draggingNpcIndex = selectedNpcIndex;
        this.draggingNpcOffset = [
          x - this.mobs[selectedNpcIndex][0],
          y - this.mobs[selectedNpcIndex][1],
        ];
        this.cursorLocation = null;
      }
    } else if (x <= CANVAS_WIDTH && y >= 0 && y <= this.tape.length + 1) {
      const tapeIndex = Math.floor(y);
      this.tapeSelectionRange = [tapeIndex];
    }
    this.drawWave();
  };

  public onCanvasMouseUp(e: React.MouseEvent) {
    const [x, y] = this.tileAt(e);
    if (this.tapeSelectionRange?.length === 1) {
      if (x >= MAP_WIDTH && x <= CANVAS_WIDTH && y >= 0 && y <= CANVAS_HEIGHT) {
        const endY = Math.min(y + 1, this.tape.length);
        this.tapeSelectionRange = [this.tapeSelectionRange[0], endY];
      }
    }
    this.draggingGoal = null;
    this.draggingNpcIndex = null;
    this.draggingNpcOffset = null;
    this.drawWave();
  };

  public onCanvasDblClick(e: React.MouseEvent) {
    const [x, y] = this.tileAt(e);
    if (this.playback) return;
    if (this.tool !== "start") {
      if (this.tool === "goal") {
        const mob = this.mobAt(x, y, (m) => this.goals.get(m));
        if (this.goalPlayer?.[0] === x && this.goalPlayer[1] === y) this.goalPlayer = null;
        else if (mob) this.goals.delete(mob);
        this.drawWave();
      }
      return;
    }
    if (x < MAP_WIDTH) {
      for (var i = 0; i < this.mobs.length; i++) {
        if (this.doesCollide(x, y, 1, this.mobs[i][0], this.mobs[i][1], NPC_INFO[this.mobs[i][2]].size)) {
          this.removeMob(i);
          break;
        }
      }
      this.drawWave();
    }
  };

  public onCanvasRightClick(e: React.MouseEvent) {
    e.preventDefault();
    const [x, y] = this.tileAt(e);
    if (this.playback || this.tool !== "start") return false;
    if (x < MAP_WIDTH) {
      for (var i = 0; i < this.mobs.length; i++) {
        if (this.doesCollide(x, y, 1, this.mobs[i][0], this.mobs[i][1], NPC_INFO[this.mobs[i][2]].size)) {
          // Only toggle charged state for manticores
          if (this.mobs[i][2] === MANTICORE) {
            const currentExtra = this.mobs[i][6];
            const originalExtra = this.mobs[i][7];

            // Don't toggle unknown manticores
            if (currentExtra === null || originalExtra === "u") {
              break;
            }

            // Toggle between charged and uncharged
            const isCurrentlyUncharged = currentExtra.startsWith("u");
            if (isCurrentlyUncharged) {
              // Switch to charged: remove 'u' prefix
              this.mobs[i][6] = currentExtra.substring(1) as MobExtra;
              this.mobs[i][7] = currentExtra.substring(1) as MobExtra; // Update originalExtra too
            } else {
              // Switch to uncharged: add 'u' prefix
              const uncharged = ("u" + currentExtra) as MobExtra;
              this.mobs[i][6] = uncharged;
              this.mobs[i][7] = uncharged; // Update originalExtra too
            }
            this.mobs[i][5] = 0; // Reset attack delay
          }
          break;
        }
      }
      this.drawWave();
    }
    return false;
  };

  public onCanvasMouseWheel(e: React.WheelEvent) {
    // Scrolling the page must not disturb a solve or the goals being edited.
    if ((this.tool === "goal" || this.tool === "item") && !this.playback) return;
    if (e.deltaY > 0) {
      this.step();
      this.drawWave();
    } else {
      this.reset();
      this.drawWave();
    }
  };

  public onCanvasMouseOut() {
    // delete dragged npc if out of map
    if (this.draggingNpcIndex !== null) {
      this.removeMob(this.draggingNpcIndex);
      this.draggingNpcIndex = null;
      this.drawWave();
    }
  };

  public onCanvasMouseMove(e: React.MouseEvent) {
    // dragging
    const [x, y] = this.tileAt(e);
    if (x < 0 || x >= MAP_WIDTH || y < 0 || y > MAP_HEIGHT) {
      return;
    }
    if (this.playback || this.tool !== "start") {
      this.mapElement!.style.cursor = this.playback ? "auto" : "pointer";
      if (this.draggingGoal && e.buttons & 0x1) {
        const { target, offset } = this.draggingGoal;
        const tile: Coordinates = [x - offset[0], y - offset[1]];
        if (target === "player") this.goalPlayer = tile;
        else this.goals.set(target, tile);
        this.drawWave();
      }
      return;
    }
    var mouseIcon = "auto";
    var dirty = false;
    var wasMousedOverNpc = this.mousedOverNpc;
    this.mousedOverNpc = null;
    for (var i = 0; i < this.mobs.length; i++) {
      if (this.doesCollide(x, y, 1, this.mobs[i][0], this.mobs[i][1], NPC_INFO[this.mobs[i][2]].size)) {
        mouseIcon = "move";
        this.mousedOverNpc = i;
        break;
      }
    }
    dirty ||= this.mousedOverNpc !== wasMousedOverNpc;

    this.mapElement!.style.cursor = mouseIcon;
    if (e.buttons & 0x1) {
      // holding left button
      if (this.draggingNpcIndex !== null && this.draggingNpcOffset !== null) {
        this.clip = null;
        this.mobs[this.draggingNpcIndex][0] = x - this.draggingNpcOffset[0];
        this.mobs[this.draggingNpcIndex][1] = y - this.draggingNpcOffset[1];
        this.mobs[this.draggingNpcIndex][3] = x - this.draggingNpcOffset[0];
        this.mobs[this.draggingNpcIndex][4] = y - this.draggingNpcOffset[1];
        this.cursorLocation = null;
      } else if (this.mode > MODE_PLAYER) {
        this.cursorLocation = [x, y];
      } else {
        this.cursorLocation = [x, y];
        this.selected = [x, y];
      }
      dirty = true;
    }
    if (dirty) {
      this.drawWave();
    }
  };

  private loadSpawns() {
    if (this.hasLoadedSpawns) {
      return;
    }
    this.hasLoadedSpawns = true;
    const { mobs: decodedMobs, isFromWaveStart, isMantiMayhem3, playerCoordinates, isReplay } = decodeURL(new URL(window.location.toString()));
    this.mobs = decodedMobs;
    this.sortMobs();
    this.setFromWaveStart(isFromWaveStart);
    this.setMantimayhem3(isMantiMayhem3);
    if (!playerCoordinates) {
      return;
    }

    if (isReplay) {
      // This is a replay URL - start the replay
      this.replay = playerCoordinates;
      this.replayTick = 0;
      this.selected = this.replay[0];
      this.step();
      this.replayAuto = setTimeout(() => this.doAutoTick(), 600);
    } else {
      // This is a spawn URL with just a player position - set position without starting replay
      this.selected = playerCoordinates[0];
    }
  }

  public copySpawnURL() {
    // TODO: this should be unified with copyReplayURL (perhaps if there's nothing in the ticker, we just copy the spawn URL)
    const mobSpecs = this.mobs.filter((mob) => mob[2] > MODE_PLAYER).map(getMobSpec);
    var url = getSpawnUrl(mobSpecs);

    // Check if player has been moved from starting position
    const playerMoved = this.selected[0] !== B5_ORIGIN_TILE[0] || this.selected[1] !== B5_ORIGIN_TILE[1];

    // Build hash fragments
    const hashParts = [];

    // Add player position if moved
    if (playerMoved) {
      hashParts.push(encodeCoordinate(this.selected));
    }

    // Add flags if enabled  
    if (this.fromWaveStart) {
      hashParts.push("_ws");
    }
    if (this.mantimayhem3) {
      hashParts.push("_mm3");
    }

    // Add hash if there are any parts
    if (hashParts.length > 0) {
      url = url.concat("#" + hashParts.join(""));
    }

    copyQ(url);
    this.onNotice("Spawn link copied.");
  }

  private getReplayData(): ReplayData {
    let lowerBound, upperBoundInclusive;
    if (this.tapeSelectionRange?.length === 2) {
      // TODO: remove tapeSelectionRange
      lowerBound = this.tapeSelectionRange[0];
      upperBoundInclusive = Math.min(
        this.tapeSelectionRange[1] + 1,
        this.tapeSelectionRange[0] + MAX_EXPORT_LENGTH
      );
    } else {
      lowerBound = 0;
      upperBoundInclusive = Math.min(this.tape.length, MAX_EXPORT_LENGTH);
    }
    var mobTicks = this.tape.slice(lowerBound, upperBoundInclusive);
    var playerPositions = this.playerTape.slice(lowerBound, upperBoundInclusive);

    // get the mob positions/specs at the start of the selection
    const mobSpecs = mobTicks[0].map(
      (value, mobIdx) =>
        [
          (value >> 16) & 0xff,
          (value >> 24) & 0xff,
          this.mobs[mobIdx][2],
          // Use original extra value for manticores if available
          this.mobs[mobIdx][2] === MANTICORE && this.mobs[mobIdx][7] !== undefined
            ? this.mobs[mobIdx][7]
            : this.mobs[mobIdx][6],
        ] as MobSpec
    );
    return { playerPositions, mobSpecs };
  }

  public copyReplayURL() {
    var url = getReplayURL(this.getReplayData(), this.fromWaveStart);
    copyQ(url);
    this.onNotice("Replay link copied.");
  }

  public togglePlayerLoS() {
    this.showPlayerLoS = !this.showPlayerLoS;
    this.drawWave();
  }

  private isPillar(x: number, y: number) {
    var isPillar = false;
    for (var j = 0; j < PILLAR_COORDS.length; j++) {
      isPillar = this.doesCollide(x, y, 1, PILLAR_COORDS[j][0], PILLAR_COORDS[j][1], 3) || isPillar;
    }
    if (y >= 0 && y < blockedTileRanges.length) {
      const ranges = blockedTileRanges[y];
      for (var j = 0; j < ranges.length; ++j) {
        const range = ranges[j];
        if (x >= range[0] && x < range[1]) {
          return true;
        }
      }
    }
    return isPillar;
  }

  private removeMob(index: number) {
    if (this.redX === this.mobs[index]) this.redX = null;
    this.clip = null;
    this.goals.delete(this.mobs[index]);
    this.mobs.splice(index, 1);
    this.tape = this.tape.map((entries) => {
      return entries.filter((_mobData, i) => i !== index);
    });
  }

  private hasLOS(
    x1: number,
    y1: number,
    // target x, y
    x2: number,
    y2: number,
    s = 1,
    r = 1,
    isNPC = false
  ): boolean {
    const dx = x2 - x1;
    const dy = y2 - y1;
    if (
      this.isPillar(x1, y1) ||
      this.isPillar(x2, y2) ||
      this.doesCollide(x1, y1, s, x2, y2, 1)
    ) {
      return false;
    }
    //assume range 1 is melee
    if (r == 1) {
      return (
        (dx < s && dx >= 0 && (dy == 1 || dy == -s)) ||
        (dy > -s && dy <= 0 && (dx == -1 || dx == s))
      );
    }
    if (isNPC) {
      var tx = Math.max(x1, Math.min(x1 + s - 1, x2));
      var ty = Math.max(y1 - s + 1, Math.min(y1, y2));
      return this.hasLOS(x2, y2, tx, ty, 1, r, false);
    }
    const dxAbs = Math.abs(dx);
    const dyAbs = Math.abs(dy);
    if (dxAbs > r || dyAbs > r) {
      return false;
    } //iFreedive
    if (dxAbs > dyAbs) {
      let xTile = x1;
      let y = (y1 << 16) + 0x8000;
      const slope = Math.trunc((dy << 16) / dxAbs); // Integer division
      const xInc = dx > 0 ? 1 : -1;
      if (dy < 0) {
        y -= 1; // For correct rounding
      }
      while (xTile !== x2) {
        xTile += xInc;
        const yTile = y >>> 16;
        if (this.isPillar(xTile, yTile)) {
          return false;
        }
        y += slope;
        const newYTile = y >>> 16;
        if (newYTile !== yTile && this.isPillar(xTile, newYTile)) {
          return false;
        }
      }
    } else {
      let yTile = y1;
      let x = (x1 << 16) + 0x8000;
      const slope = Math.trunc((dx << 16) / dyAbs); // Integer division
      const yInc = dy > 0 ? 1 : -1;
      if (dx < 0) {
        x -= 1; // For correct rounding
      }
      while (yTile !== y2) {
        yTile += yInc;
        const xTile = x >>> 16;
        if (this.isPillar(xTile, yTile)) {
          return false;
        }
        x += slope;
        const newXTile = x >>> 16;
        if (newXTile !== xTile && this.isPillar(newXTile, yTile)) {
          return false;
        }
      }
    }
    return true;
  }

  private doesCollide(
    x: number,
    y: number,
    s: number,
    x2: number,
    y2: number,
    s2: number
  ) {
    if (x > x2 + s2 - 1 || x + s - 1 < x2 || y - s + 1 > y2 || y < y2 - s2 + 1) {
      return false;
    }
    return true;
  }

  private static key = (x: number, y: number) => y * 64 + x;

  private footprint(x: number, y: number, size: number) {
    const keys: number[] = [];
    for (let dx = 0; dx < size; dx++) for (let dy = 0; dy < size; dy++) keys.push(LineOfSight.key(x + dx, y - dy));
    return keys;
  }

  private getClip() {
    if (!this.clip) {
      const [x, y] = this.lastPlayer ?? this.selected;
      this.clip = new Set(this.mobs.flatMap(([mx, my, t]) => this.footprint(mx, my, NPC_INFO[t].size)));
      this.clip.add(LineOfSight.key(x, y));
    }
    return this.clip;
  }

  /** NPC tiles the player has run through and nothing blocks at the moment. */
  public clearedTiles(): Coordinates[] {
    const { clip } = this;
    if (!clip) return [];
    const [x, y] = this.lastPlayer ?? this.selected;
    const player = LineOfSight.key(x, y);
    const cleared = this.mobs
      .flatMap(([mx, my, t]) => this.footprint(mx, my, NPC_INFO[t].size))
      .filter((key) => key === player || !clip.has(key));
    return [...new Set(cleared)].map((key) => [key % 64, Math.floor(key / 64)]);
  }

  /**
   * Unblock the tiles the player ran over to get to `selected`. `via` is the tile
   * in between; when it is not given, it is the one the game's pathing takes.
   */
  private movePlayer(via?: { x: number; y: number } | null) {
    const from = this.lastPlayer;
    const [x, y] = this.selected;
    this.lastPlayer = [x, y];
    if (!from || (from[0] === x && from[1] === y)) return;
    const clip = this.getClip();
    clip.delete(LineOfSight.key(from[0], from[1]));
    if (via === undefined && Math.max(Math.abs(x - from[0]), Math.abs(y - from[1])) <= 2) {
      const arena = getArena();
      try {
        const start = arena.tile(fromLosPoint({ x: from[0], y: from[1] }));
        const move = arena.moves[start][arena.moveOf[start * arena.count + arena.tile(fromLosPoint({ x, y }))]];
        via = move.mid < 0 ? null : toLosPoint(arena.point(move.mid));
      } catch {
        // Off the arena floor, where the board lets you put the player but the game does not.
      }
    }
    if (via) clip.delete(LineOfSight.key(via.x, via.y));
    clip.add(LineOfSight.key(x, y));
  }

  private legalPosition(x: number, y: number, size: number) {
    if (y - (size - 1) < 0 || x + (size - 1) > MAP_WIDTH) {
      return false;
    }
    for (var i = 0; i < PILLAR_COORDS.length; i++) {
      if (this.doesCollide(x, y, size, PILLAR_COORDS[i][0], PILLAR_COORDS[i][1], 3)) {
        return false;
      }
    }
    // test collisions with walls
    for (var yy = y - size + 1; yy <= y; yy++) {
      const ranges = blockedTileRanges[yy];
      for (var j = 0; j < ranges.length; ++j) {
        const range = ranges[j];
        if (x + size > range[0] && x < range[1]) {
          return false;
        }
      }
    }
    const clip = this.getClip();
    return !this.footprint(x, y, size).some((key) => clip.has(key));
  }

  private sortMobs() {
    this.mobs = this.mobs.sort(function (a, b) {
      const aId = NPC_INFO[a[2]].id;
      const bId = NPC_INFO[b[2]].id;
      return aId - bId;
    });
  }

  public place() {
    if (this.cursorLocation) {
      if (this.mode > 0) {
        //x y mode ox oy cooldown extra
        //prevent 2 mobs on same tile
        for (var i = 0; i < this.mobs.length; i++) {
          if (
            this.mobs[i][3] == this.cursorLocation[0] &&
            this.mobs[i][4] == this.cursorLocation[1]
          ) {
            return;
          }
        }
        // Create mob array
        const newMob: Mob = [
          this.cursorLocation[0],
          this.cursorLocation[1],
          this.mode,
          this.cursorLocation[0],
          this.cursorLocation[1],
          0,
          this.modeExtra,
        ];

        // Store original extra for manticores
        if (this.mode === MANTICORE && this.modeExtra) {
          newMob.push(this.modeExtra);
        }

        this.clip = null;
        this.mobs.push(newMob);
        this.sortMobs();
        // Only reset mode after successfully placing an NPC
        this.mode = 0;
        this.modeExtra = null;
      } else {
        this.selected = [...this.cursorLocation];
      }
      this.cursorLocation = null;
      this.drawWave();
    }
  }

  private advanceReplay() {
    if (this.replay && this.replayTick !== null) {
      if (this.replay[this.replayTick]) {
        this.selected = this.replay[this.replayTick];
      } else {
        this.reset();
      }
      this.replayTick++;
      if (this.replayAuto) {
        clearTimeout(this.replayAuto);
        this.replayAuto = setTimeout(() => this.doAutoTick(), 600);
      }
    }
  }

  private moveMobs(canMove: boolean, canGainLos: boolean, redXActive: boolean) {
    for (var i = 0; i < this.mobs.length; i++) {
      if (this.mobs[i][2] < 8) {
        var mob = this.mobs[i];
          mob[5]--; // Decrement cooldown
          var x = mob[0];
          var y = mob[1];
          var t = mob[2];
          const { size: s, range: r } = NPC_INFO[t];

        if (canMove && !(canGainLos && this.hasLOS(x, y, this.selected[0], this.selected[1], s, r, true))) {
          let dx = x + Math.sign(this.selected[0] - x);
          let dy = y + Math.sign(this.selected[1] - y);
          if (this.doesCollide(x, y, s, this.selected[0], this.selected[1], 1)) {
            // a red-x'd NPC does not even try to move, so it does not block its tiles again either
            if (redXActive && mob === this.redX) continue;
            const [stepX, stepY] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(Math.random() * 4)];
            dx = x + stepX;
            dy = y + stepY;
          } else if (this.doesCollide(dx, dy, s, this.selected[0], this.selected[1], 1)) {
            //allows corner safespotting
            dy = mob[1];
          }
          const clip = this.getClip();
          this.footprint(x, y, s).forEach((key) => clip.delete(key));
          // 1x1 cannot cut corners around pillars for some reason
          if (
            this.legalPosition(dx, dy, s) &&
            (s > 1 ||
              (this.legalPosition(dx, y, s) && this.legalPosition(x, dy, s)))
          ) {
            // move diagonally
            mob[0] = dx;
            mob[1] = dy;
          } else if (this.legalPosition(dx, y, s)) {
            mob[0] = dx;
          } else if (this.legalPosition(x, dy, s)) {
            mob[1] = dy;
          }
          this.footprint(mob[0], mob[1], s).forEach((key) => clip.add(key));
        }
      }
    }
  }

  private handleManticoreCharging(canAttack: boolean) {
    // Find manticores that should start charging
    let manticoresStartingToCharge: number[] = [];
    for (var i = 0; i < this.mobs.length; i++) {
      if (this.mobs[i][2] === MANTICORE) {
        const mob = this.mobs[i];
        const currentExtra = mob[6];
        const x = mob[0];
        const y = mob[1];

        const isUncharged = currentExtra?.startsWith('u') ?? false;

        if (isUncharged && canAttack && this.hasLOS(x, y, this.selected[0], this.selected[1], NPC_INFO[MANTICORE].size, NPC_INFO[MANTICORE].range, true)) {
          manticoresStartingToCharge.push(i);
        }
      }
    }

    if (manticoresStartingToCharge.length === 0) {
      return;
    }

    // Check if there's already a charged/charging manticore to inherit from
    let establishedStyle: string | null = null;
    for (var i = 0; i < this.mobs.length; i++) {
      if (this.mobs[i][2] === MANTICORE && !manticoresStartingToCharge.includes(i)) {
        const mob = this.mobs[i];
        const currentExtra = mob[6];

        const isChargedOrCharging = currentExtra && !currentExtra.startsWith('u');

        if (isChargedOrCharging) {
          establishedStyle = currentExtra;
          break;
        }
      }
    }

    // Determine styles for the charging manticores
    let knownStyles: string[] = [];
    if (!establishedStyle) {
      for (const idx of manticoresStartingToCharge) {
        const originalExtra = this.mobs[idx][7];
        if (originalExtra && originalExtra !== "u") {
          const baseStyle = originalExtra.startsWith("u") ? originalExtra.substring(1) : originalExtra;
          if (!knownStyles.includes(baseStyle)) {
            knownStyles.push(baseStyle);
          }
        }
      }
    }

    let groupSelectedStyle: MobExtra | null = null;
    if (knownStyles.length > 1) {
      groupSelectedStyle = knownStyles[Math.floor(Math.random() * knownStyles.length)] as MobExtra;
    }

    let randomStyleForUnknowns: MobExtra | null = null;

    for (const idx of manticoresStartingToCharge) {
      const mob = this.mobs[idx];
      const originalExtra = mob[7];
      const currentExtra = mob[6];

      let chargedStyle: MobExtra = null;

      if (establishedStyle) {
        chargedStyle = establishedStyle as MobExtra;
      } else if (groupSelectedStyle) {
        chargedStyle = groupSelectedStyle;
      } else if (currentExtra && currentExtra.startsWith("u") && currentExtra.length > 1) {
        chargedStyle = currentExtra.substring(1) as MobExtra;
      } else if (currentExtra === "u") {
        if (knownStyles.length === 1) {
          chargedStyle = knownStyles[0] as MobExtra;
        } else if (knownStyles.length > 1) {
          chargedStyle = groupSelectedStyle;
        } else {
          if (!randomStyleForUnknowns) {
            const patterns = this.mantimayhem3 ? MM3_PATTERNS : STANDARD_PATTERNS;
            randomStyleForUnknowns = patterns[Math.floor(Math.random() * patterns.length)] as MobExtra;
          }
          chargedStyle = randomStyleForUnknowns;
        }
      }

      if (chargedStyle) {
        mob[6] = chargedStyle;
        mob[5] = MANTICORE_CHARGE_TIME;
      }

      if (originalExtra === "u" && chargedStyle &&
        !establishedStyle && knownStyles.length === 0) {
        mob[7] = ("u" + chargedStyle) as MobExtra;
      }
    }
  }

  private processAttacks(canAttack: boolean): { line: TapeEntry, manticoreFired: boolean } {
    let line: TapeEntry = [];
    let manticoreFiredThisTick = false;

    for (var i = 0; i < this.mobs.length; i++) {
      if (this.mobs[i][2] < 8) {
        var mob = this.mobs[i];
        var x = mob[0];
        var y = mob[1];
        var t = mob[2];
        const { size: s, range: r } = NPC_INFO[t];
        var attacked = 0;

        if (canAttack && this.hasLOS(x, y, this.selected[0], this.selected[1], s, r, true)) {
          if (mob[2] === MANTICORE) {
            const currentExtra = mob[6];
            const isCharged = currentExtra && !currentExtra.startsWith('u');

            if (isCharged && mob[5] <= 0 && !manticoreFiredThisTick) {
              this.manticoreTicksRemaining[i] = 3;
              attacked = 1;
              mob[5] = NPC_INFO[t].cd;
              manticoreFiredThisTick = true;
            }
          } else {
            if (mob[5] <= 0) {
              attacked = 1;
              mob[5] = NPC_INFO[t].cd;
            }
          }
        }
        const value = attacked | ((x & 0xff) << 16) | ((y & 0xff) << 24);
        line.push(value);
      }
    }

    return { line, manticoreFired: manticoreFiredThisTick };
  }

  private recordManticoreOrbSequence(line: TapeEntry) {
    Object.entries(this.manticoreTicksRemaining).forEach(([idx, ticks]) => {
      const index = Number(idx);
      if (ticks > 0 && this.mobs[index]) {
        const manticoreMode = this.mobs[index][6]!;
        const manticoreStyles = MANTICORE_PATTERNS[manticoreMode];
        const currentStyle = manticoreStyles[3 - ticks];
        const prevLine = line[index];
        line[index] = 1 | (currentStyle << 8) | (prevLine & 0xffff0000);
        this.manticoreTicksRemaining[index] = ticks - 1;
      } else {
        delete this.manticoreTicksRemaining[index];
      }
    });
  }

  public step(draw: boolean = false) {
    if (this.playback) {
      this.seekPlayback((this.playbackTick + 1) % this.playback.frames.length);
      return;
    }
    // Capture the player's position when stepping begins
    if (this.tickCount === 0 && !this.replay) {
      this.stepStartPosition = [...this.selected];
    }

    this.advanceReplay();
    this.simulateTick(true);
    if (draw) {
      this.drawWave();
    }
  }

  private redXActive = true;

  /** One NPC tick, reacting to where the player now is. A walk click makes the red-x inactive. */
  private simulateTick(redXActive = this.redXActive) {
    this.redXActive = redXActive;
    this.movePlayer();

    if (this.mode == 0 && this.mobs.length > 0) {
      const canAttack = this.fromWaveStart ? this.tickCount >= DELAY_FIRST_ATTACK_TICKS : true;
      const canMove = this.fromWaveStart ? this.tickCount > 0 : true;
      const canGainLos = this.fromWaveStart ? this.tickCount > 1 : true;

      // Move all mobs
      this.moveMobs(canMove, canGainLos, this.redXActive);

      // Handle manticore charging
      this.handleManticoreCharging(canAttack);

      // Process attacks
      const { line, manticoreFired } = this.processAttacks(canAttack);

      // Record manticore orb progression in attack tape
      this.recordManticoreOrbSequence(line);

      if (manticoreFired) {
        this.delayAllReadyMantis();
      }

      // Record this tick's player position and mob actions to history
      this.playerTape.push([this.selected[0], this.selected[1]]);
      this.tape.push(line);
    }
    this.tickCount++;
  }

  private delayAllReadyMantis() {
    this.mobs
      .filter((mob) => {
        if (mob[2] !== MANTICORE || mob[5] > 0) return false;
        const currentExtra = mob[6];
        // Check if charged (not starting with 'u')
        return currentExtra && !currentExtra.startsWith('u');
      })
      .forEach((mob) => {
        mob[5] = MANTICORE_DELAY;
      });
  }

  private stopReplay() {
    this.replay = null;
    this.replayTick = null;
    if (this.replayAuto) {
      clearTimeout(this.replayAuto);
    }
    this.replayAuto = null;
    this.updateUi();
  }

  private isSpawnBlocked([x, y]: Coordinates) {
    const [playerX, playerY] = this.selected;
    const distance = Math.max(Math.abs(x - playerX), Math.abs(y - playerY));
    return distance <= 4;
  }

  public randomiseSpawns() {
    const available = SPAWNS.filter((spawn) => !this.isSpawnBlocked(spawn));
    if (available.length < this.mobs.length) {
      return false;
    }
    if (this.mobs.length === 0) {
      return true;
    }

    for (const mob of this.mobs) {
      const index = Math.floor(Math.random() * available.length);
      const [[x, y]] = available.splice(index, 1);
      mob[3] = x;
      mob[4] = y;
      if (mob[2] === MANTICORE) {
        mob[7] = "u";
      }
    }

    this.stopReplay();
    this.stepStartPosition = null;
    this.mode = MODE_PLAYER;
    this.modeExtra = null;
    this.mousedOverNpc = null;
    this.reset();
    return true;
  }

  public remove() {
    this.load([], null, this.fromWaveStart);
  }

  public reset() {
    if (this.playback) {
      this.seekPlayback(0);
      return;
    }
    this.restoreLayout();
    if (this.replay) {
      this.replayTick = 0;
      this.selected = this.replay[0];
    } else if (this.stepStartPosition) {
      // Reset player to position at start of stepping (like replay mode does)
      this.selected = [...this.stepStartPosition];
    }
    this.draggingNpcIndex = null;
    this.draggingNpcOffset = null;
    this.cursorLocation = null;
    this.drawWave();
  }

  /** Put every NPC back where it started, as if no tick had passed. */
  private restoreLayout() {
    for (var i = 0; i < this.mobs.length; i++) {
      this.mobs[i][0] = this.mobs[i][3];
      this.mobs[i][1] = this.mobs[i][4];
      this.mobs[i][5] = 0;

      // Reset manticores to their original state
      if (this.mobs[i][2] === MANTICORE) {
        const originalExtra = this.mobs[i][7];
        if (originalExtra !== undefined) {
          // Restore the original extra value
          this.mobs[i][6] = originalExtra;
        }
      }
    }
    this.manticoreTicksRemaining = {};
    this.tape = [];
    this.playerTape = [];
    this.tapeSelectionRange = null;
    this.tickCount = 0;
    this.clip = null;
    this.lastPlayer = null;
    this.redX = null;
    this.redXActive = true;
  }

  public setMode(m: number, extra?: MobExtra, initPosition: boolean = false) {
    if (this.playback) this.stopPlayback();
    this.tool = "start";
    if (initPosition && this.cursorLocation === null) {
      this.cursorLocation = [...this.selected];
    }
    this.mode = m;
    this.modeExtra = extra ?? null;
    this.drawWave();
  }

  private drawLOS(
    x: number,
    y: number,
    s: number,
    r: number,
    isNPC: boolean,
    color = "red"
  ) {
    if (!this.ctx) {
      return;
    }
    if (this.showPlayerLoS) {
      this.ctx.globalAlpha = 0.15;
    } else {
      this.ctx.globalAlpha = 0;
    }

    for (var i = 0; i < MAP_WIDTH * MAP_HEIGHT; i++) {
      this.ctx.fillStyle = color;

      var x2 = i % MAP_WIDTH;
      var y2 = Math.floor(i / MAP_HEIGHT);

      if (this.hasLOS(x, y, x2, y2, s, r, isNPC)) {
        this.ctx.fillRect(x2 * TILE_SIZE, y2 * TILE_SIZE, TILE_SIZE, TILE_SIZE);
      }
    }
    this.ctx.globalAlpha = 1;
  }

  public drawWave() {
    this.updateUi();
    if (!this.ctx) return;
    this.renderWave();
    if (this.playback) drawPlayback(this.ctx, this, this.playback, this.playbackTick);
    else drawSetup(this.ctx, this, this.images);
  }

  private renderWave() {
    if (!this.ctx || !this.mapElement) {
      return;
    }
    const ctx = this.ctx;
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.mapElement.width, this.mapElement.height);

    const scale = (p: number) => p * TILE_SIZE;
    function drawManticorePattern(pattern: number[], x: number, y: number, isTransparent: boolean = false) {
      pattern.forEach((colorIndex, index) => {
        if (!ctx) {
          return;
        }
        const color = MANTICORE_ATTACKS[colorIndex];
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        if (isTransparent) {
          ctx.globalAlpha = 0.35;
        }
        ctx.beginPath();
        ctx.arc(scale(x + 2.5), scale(y - index + 0.5), TILE_SIZE / 2, 0, Math.PI * 2);
        ctx.fill();
        if (isTransparent) {
          ctx.globalAlpha = 1;
        }
      });
    }

    function drawVenatorCenterTile(x: number, y: number, size: number, isSource: boolean) {
      const [centerX, centerY] = getCenterTile(x, y, size);
      const tileCenterX = scale(centerX + 0.5);
      const tileCenterY = scale(centerY + 0.5);
      const markerRadius = TILE_SIZE * 0.26;

      ctx.save();
      ctx.fillStyle = isSource ? "#ffd400" : "#ff69b4";
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tileCenterX, tileCenterY - markerRadius);
      ctx.lineTo(tileCenterX + markerRadius, tileCenterY);
      ctx.lineTo(tileCenterX, tileCenterY + markerRadius);
      ctx.lineTo(tileCenterX - markerRadius, tileCenterY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    const checkerColor = CHECKER ? "#eee" : "#fff";
    for (var i = 0; i < MAP_WIDTH * MAP_HEIGHT; i++) {
      const x = i % MAP_WIDTH;
      const y = Math.floor(i / MAP_WIDTH);
      ctx.fillStyle = (i + (y % 2)) % 2 ? "#fff" : checkerColor;
      ctx.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
    }
    // colosseum border
    ctx.fillStyle = "#000";
    blockedTileRanges.forEach((ranges, y) => {
      ranges.forEach((range) => {
        if (!ctx) {
          return;
        }
        ctx.fillRect(
          scale(range[0]),
          scale(y),
          scale(range[1] - range[0]),
          scale(1)
        );
      });
    });

    //pillars
    ctx.fillStyle = "#222";
    for (var i = 0; i < PILLAR_COORDS.length; i++) {
      ctx.fillRect(
        PILLAR_COORDS[i][0] * TILE_SIZE,
        (PILLAR_COORDS[i][1] + 1) * TILE_SIZE,
        3 * TILE_SIZE,
        -3 * TILE_SIZE
      );
    }
    if (this.showSpawns) {
      ctx.save();
      ctx.fillStyle = ctx.strokeStyle = "#999";
      ctx.setLineDash([4, 3]);
      const size = scale(3);
      for (const spawn of SPAWNS) {
        const [x, y] = spawn;
        const left = scale(x);
        const top = scale(y - 2);
        const blocked = this.isSpawnBlocked(spawn);
        ctx.globalAlpha = blocked ? 0.12 : 0.35;
        ctx.fillRect(left, top, size, size);
        if (blocked) {
          ctx.globalAlpha = 0.55;
          ctx.strokeRect(left + 0.5, top + 0.5, size - 1, size - 1);
        }
      }
      ctx.restore();
    }
    ctx.fillStyle = "#9F9";
    ctx.fillRect(scale(B5_ORIGIN_TILE[0]), scale(B5_ORIGIN_TILE[1]), TILE_SIZE, TILE_SIZE);
    //mobs
    for (var i = 0; i < this.mobs.length; i++) {
      var x = this.mobs[i][0];
      var y = this.mobs[i][1];
      const t = this.mobs[i][2];
      var { size: s, range: r, color: c } = NPC_INFO[t];
      ctx.fillStyle = ctx.strokeStyle = c;
      if (t < 8) {
        ctx.fillRect(x * TILE_SIZE, (y + 1) * TILE_SIZE, 1 * TILE_SIZE, -1 * TILE_SIZE);
        ctx.strokeRect(x * TILE_SIZE + 1, (y + 1) * TILE_SIZE - 1, s * TILE_SIZE, -s * TILE_SIZE);
      }
      if (this.mode == 0 && this.hasLOS(x, y, this.selected[0], this.selected[1], s, r, true)) {
        ctx.fillStyle = "black";
        ctx.fillRect(x * TILE_SIZE, (y + 1) * TILE_SIZE, (1 * TILE_SIZE) / 4, (-1 * TILE_SIZE) / 4);
      }
    }
    if (this.draggingNpcIndex !== null) {
      // currently dragging an NPC, draw its LOS
      const t = this.mobs[this.draggingNpcIndex][2];
      this.drawLOS(
        this.mobs[this.draggingNpcIndex][0],
        this.mobs[this.draggingNpcIndex][1],
        NPC_INFO[t].size,
        NPC_INFO[t].range,
        t > 0,
        NPC_INFO[t].color
      );
      // draw minotaur line-of-sight (from center tile as if it were a player)
      if (t === MINOTAUR) {
        this.drawLOS(
          this.mobs[this.draggingNpcIndex][0] + 1,
          this.mobs[this.draggingNpcIndex][1] - 1,
          1,
          MINOTAUR_HEAL_RANGE,
          false,
          MINOTAUR_HEAL_COLOR
        );
      }
    } else if (this.cursorLocation) {
      // currently placing an NPC, draw its LOS
      var { size: s, range: r, color: c } = NPC_INFO[this.mode];
      this.drawLOS(this.cursorLocation[0], this.cursorLocation[1], s, r, this.mode > 0, c);

      // draw minotaur line-of-sight (from center tile as if it were a player)
      if (this.mode === MINOTAUR) {
        this.drawLOS(
          this.cursorLocation[0] + 1,
          this.cursorLocation[1] - 1,
          1,
          MINOTAUR_HEAL_RANGE,
          false,
          MINOTAUR_HEAL_COLOR
        );
      }
    }

    var { size: s, range: r, color: c } = NPC_INFO[NPC_TYPES.PLAYER];

    // draw player
    ctx.fillStyle = ctx.strokeStyle = c;
    ctx.fillRect(
      this.selected[0] * TILE_SIZE,
      (this.selected[1] + 1) * TILE_SIZE,
      1 * TILE_SIZE,
      -1 * TILE_SIZE
    );
    ctx.strokeRect(
      this.selected[0] * TILE_SIZE,
      (this.selected[1] + 1) * TILE_SIZE,
      s * TILE_SIZE,
      -s * TILE_SIZE
    );
    if (this.images[0]) {
      ctx.drawImage(
        this.images[0]!,
        this.selected[0] * TILE_SIZE,
        (this.selected[1] - s + 1) * TILE_SIZE,
        s * TILE_SIZE,
        s * TILE_SIZE
      );
    }

    if (this.cursorLocation) {
      var { size: s, range: r, color: c } = NPC_INFO[this.mode];
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = ctx.strokeStyle = c;
      ctx.fillRect(
        this.cursorLocation[0] * TILE_SIZE,
        (this.cursorLocation[1] + 1) * TILE_SIZE,
        1 * TILE_SIZE,
        -1 * TILE_SIZE
      );
      ctx.strokeRect(
        this.cursorLocation[0] * TILE_SIZE,
        (this.cursorLocation[1] + 1) * TILE_SIZE,
        s * TILE_SIZE,
        -s * TILE_SIZE
      );
      // draw image for anything that's not a player
      if (this.images[this.mode] && this.mode !== 0 && this.mode !== MODE_PLAYER) {
        ctx.drawImage(
          this.images[this.mode]!,
          this.cursorLocation[0] * TILE_SIZE,
          (this.cursorLocation[1] - s + 1) * TILE_SIZE,
          s * TILE_SIZE,
          s * TILE_SIZE
        );
      }
      if (this.mode === MANTICORE && this.modeExtra) {
        // Don't draw orbs for unknown manticores
        if (this.modeExtra !== "u") {
          const colorPattern = MANTICORE_PATTERNS[this.modeExtra];
          const isUncharged = this.modeExtra.startsWith("u");
          drawManticorePattern(colorPattern, this.cursorLocation[0], this.cursorLocation[1], isUncharged);
        }
      }
      ctx.globalAlpha = 1;
    }
    // ticker tape
    const offset = TICKER_START_X;
    const tickerStartY = (idx: number) => TILE_SIZE * idx;
    for (var i = 0; i < this.tape.length; i++) {
      if (this.fromWaveStart && i < DELAY_FIRST_ATTACK_TICKS) {
        ctx.fillStyle = i % 2 == 0 ? "#666" : "#777";
      } else {
        ctx.fillStyle = i % 2 == 0 ? "#ddd" : "#eee";
      }
      ctx.fillRect(offset, TILE_SIZE * i, TILE_SIZE * TICKER_WIDTH, TILE_SIZE);
      for (var j = 0; j < this.tape[i].length; j++) {
        const value = this.tape[i][j];
        var attacked = value & 0xff;
        var t = this.mobs[j][2];
        if (t > 0 && attacked) {
          ctx.fillStyle = NPC_INFO[t].color;
          ctx.fillRect(offset + TILE_SIZE * j, tickerStartY(i), TILE_SIZE, TILE_SIZE);
        }
        if (attacked && t === MANTICORE) {
          const pattern = (value >> 8) & 0xff;
          ctx.fillStyle = MANTICORE_ATTACKS[pattern];
          ctx.beginPath();
          ctx.arc(
            offset + TILE_SIZE * (j + 0.5),
            TILE_SIZE * (i + 0.5),
            TILE_SIZE / 2,
            0,
            Math.PI * 2
          );
          ctx.fill();
          ctx.strokeStyle = "white";
          ctx.stroke();
        }
      }
    }
    // ticker tape selection
    if (this.tapeSelectionRange?.length) {
      ctx.fillStyle = "yellow";
      ctx.globalAlpha = 0.25;
      const tapeStartY = this.tapeSelectionRange[0];
      const tapeEndY =
        this.tapeSelectionRange.length >= 2 ? this.tapeSelectionRange[1] : tapeStartY + 1;
      ctx.fillRect(
        offset,
        tickerStartY(tapeStartY),
        TILE_SIZE * TICKER_WIDTH,
        (tapeEndY - tapeStartY) * TILE_SIZE
      );
      ctx.globalAlpha = 1;
    }
    // mobs
    const minotaurs = this.mobs.filter((m) => m[2] === MINOTAUR);
    for (var i = 0; i < this.mobs.length; i++) {
      const [x, y, t] = this.mobs[i];
      const s = NPC_INFO[this.mobs[i][2]].size;
      // Skip player (type 0) - should never be in mobs array
      if (!t || t === 0 || t === MODE_PLAYER) {
        continue;
      }
      if (this.images[t] && t !== 0) {
        ctx.drawImage(
          this.images[t],
          x * TILE_SIZE,
          (y - s + 1) * TILE_SIZE,
          s * TILE_SIZE,
          s * TILE_SIZE
        );
      }
      const mobExtra = this.mobs[i][6];
      if (t === MANTICORE && mobExtra && mobExtra !== "u") {
        const colorPattern = MANTICORE_PATTERNS[mobExtra];
        // Check if uncharged by looking at the extra string
        const isUncharged = mobExtra.startsWith('u');
        drawManticorePattern(colorPattern, x, y, isUncharged);
      }

      // only odd-size npcs are healable for now
      if (s % 2 == 1) {
        const centerOffset = (s - 1) / 2;
        ctx.lineWidth = 3;
        for (const [mX, mY] of minotaurs) {
          if (
            this.hasLOS(
              mX + 1,
              mY - 1,
              x + centerOffset,
              y - centerOffset,
              1,
              MINOTAUR_HEAL_RANGE,
              false
            )
          ) {
            ctx.strokeStyle = MINOTAUR_HEAL_COLOR;
            ctx.beginPath();
            ctx.moveTo((mX + 1.5) * TILE_SIZE, (mY - 0.5) * TILE_SIZE);
            ctx.lineTo((x + s / 2) * TILE_SIZE, (y - s / 2 + 1) * TILE_SIZE);
            ctx.stroke();
          }
        }
        ctx.lineWidth = 1;
      }

      if (this.showVenatorBounce && this.mousedOverNpc !== null && this.mousedOverNpc !== i) {
        // venator bounce candidate
        ctx.strokeStyle = "#ff69b4";
        ctx.lineWidth = 5;
        const [sX, sY, sT] = this.mobs[this.mousedOverNpc];
        if (
          canBounce(sX, sY, NPC_INFO[sT].size, this.mobs[i][0], this.mobs[i][1], s, (from, to) =>
            this.hasLOS(from[0], from[1], to[0], to[1], 1, VENATOR_LOS_RANGE, false)
          )
        ) {
          ctx.strokeRect(x * TILE_SIZE, (y - s + 1) * TILE_SIZE, TILE_SIZE * s, TILE_SIZE * s);
        }
        ctx.lineWidth = 1;
      }
      if (this.showVenatorBounce) {
        drawVenatorCenterTile(x, y, s, this.mousedOverNpc === i);
      }
    }

    ctx.font = "16px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "red";
    ctx.fillText("North", (MAP_WIDTH / 2) * TILE_SIZE, 4);
    ctx.fillStyle = "white";
    ctx.fillText("South", (MAP_WIDTH / 2) * TILE_SIZE, (MAP_HEIGHT - 1) * TILE_SIZE + 4);
  }

  // exposed for testing
  public _setSelected(
    s: Coordinates,
    _mode: number,
    _extra: MobExtra | null = null
  ) {
    this.selected = s;
    this.cursorLocation = s;
    this.mode = _mode;
    this.modeExtra = _extra;
  }

  public _getMobs() {
    return this.mobs;
  }
}
