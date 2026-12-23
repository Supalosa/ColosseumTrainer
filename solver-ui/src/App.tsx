import {
  CSSProperties,
  MouseEventHandler,
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { MobExtra } from "./types";
import { ManticoreOverlay } from "./ManticoreOverlay";
import { LineOfSight } from "./lineOfSight";

import "./App.css";
import { NpcType } from "./constants";
import { SolverPanel } from "./SolverPanel";

function App() {
  const [isDragging, setDragging] = useState(false);
  const [notice, setNotice] = useState("");

  const [lineOfSight, setLineOfSight] = useState<LineOfSight | null>(null);
  
  useSyncExternalStore((s) => {
    lineOfSight?.subscribe(s);
    return () => lineOfSight?.unsubscribe(s);
  }, () => lineOfSight?.getUiState());

  const uiState = lineOfSight?.getUiState();

  const currentReplayLength = uiState?.replayLength;
  const isReplaying = uiState?.isReplaying;
  const canSaveReplay = uiState?.canSaveReplay;
  const replayTick = uiState?.replayTick;

  function handleCanvas(canvas: HTMLCanvasElement | null) {
    if (lineOfSight) {
      return;
    }
    if (!canvas) {
      return;
    }
    const newLos = new LineOfSight();
    newLos.onNotice = setNotice;
    newLos.initDOM(canvas);
    setLineOfSight(newLos);
  }

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      lineOfSight?.handleKeyDown(e);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [lineOfSight]);

  const handleMaybeDrop = () => {
    if (isDragging) {
      lineOfSight?.place();
    }
    setDragging(false);
  };

  const DraggableUnitButton = useCallback(
    (
      props: UnitButtonProps & {
        mode: NpcType;
        extra?: MobExtra;
      },
    ) => {
      const { mode, extra } = props;
      return (
        <UnitButton
          {...props}
          onMouseDown={(e) => {
            lineOfSight?.setMode(mode, extra);
            setDragging(true);
            e.preventDefault();
          }}
          onClick={(e) => {
            lineOfSight?.setMode(mode, extra, true);
            setDragging(true);
            e.preventDefault();
            e.stopPropagation();
          }}
        />
      );
    },
    [lineOfSight],
  );

  return (
    <>
      <div className="frame units-frame" onMouseUp={() => setDragging(false)}>
        {/* this div houses the clear & place npc buttons *column* */}
        <div className="controls-column">
          {/* this div houses the clear & place npc buttons *row* within the column*/}
          <div className="controls-row">
            <button onClick={() => lineOfSight?.remove()}>Clear</button>
            <button onClick={() => lineOfSight?.place()}>Place NPC</button>
          </div>
          {/* this is the row below the clear & place npc buttons row that acts as a placeholder */}
          <div className="controls-placeholder">
            {lineOfSight?.mantimayhem3 && <div style={{ height: "64px" }}></div>}
          </div>
        </div>
        {/* this div houses the player & npc buttons *column* */}
        <div className="units-column">
          {/* this div houses the player & npc buttons *row* within the column */}
          <div className="units-row">
            <DraggableUnitButton
              mode={0}
              image="./player.png"
              borderColor="red"
              tooltip="Place the Player by dragging onto the map."
            />
            <DraggableUnitButton
              mode={1}
              image="./serpent_shaman.png"
              borderColor="cyan"
              tooltip="Place a Serpent Shaman by dragging onto the map (spawned at the start at the wave)"
            />
            <DraggableUnitButton
              mode={2}
              image="./javelin_colossus.png"
              borderColor="lime"
              tooltip="Place a Javelin Colossus by dragging onto the map."
            />
            <DraggableUnitButton
              mode={3}
              image="./jaguar_warrior.png"
              borderColor="orange"
              tooltip="Place a Jaguar Warrior by dragging onto the map."
            />
            <DraggableUnitButton
              mode={4}
              extra="u"
              overlay={null}
              image="./manticore.png"
              borderColor="purple"
              tooltip="Place an Unknown Manticore by dragging onto the map."
            />
            <DraggableUnitButton
              mode={4}
              extra="r"
              overlay={<ManticoreOverlay order={["range", "mage", "melee"]} />}
              image="./manticore.png"
              borderColor="purple"
              tooltip="Place a charged Manticore (range first) by dragging onto the map. Toggle charged/uncharged by right clicking"
            />
            <DraggableUnitButton
              mode={4}
              extra="m"
              overlay={<ManticoreOverlay order={["mage", "range", "melee"]} />}
              image="./manticore.png"
              borderColor="purple"
              tooltip="Place a charged Manticore (mage first) by dragging onto the map. Toggle charged/uncharged by right clicking"
            />
            <DraggableUnitButton
              mode={5}
              image="./minotaur.png"
              borderColor="purple"
              tooltip="Place a Minotaur by dragging onto the map."
            />
            <DraggableUnitButton
              mode={6}
              image="./shockwave_colossus.png"
              borderColor="purple"
              tooltip="Place a Shockwave Colossus by dragging onto the map."
            />
            <DraggableUnitButton
              mode={7}
              overlay={
                <span style={{ fontSize: 16, fontWeight: "bold" }}>+</span>
              }
              image="./serpent_shaman.png"
              borderColor="cyan"
              tooltip='Place a Reinforcement Serpent Shaman. These "wiggle" differently from shamans spawned at the start of the wave.'
            />
          </div>
          {/* this is the mantimayhem 3 units row that appear conditionally */}
          {lineOfSight?.mantimayhem3 && (
            <div className="units-row mm3-row">
              {/* 3 placeholder units on the left */}
              <div style={{ width: 64, height: 64 }}></div>
              <div style={{ width: 64, height: 64 }}></div>
              <div style={{ width: 64, height: 64 }}></div>
              <DraggableUnitButton
                mode={4}
                extra="Mrm"
                overlay={
                  <ManticoreOverlay order={["melee", "range", "mage"]} />
                }
                image="./manticore.png"
                borderColor="purple"
                tooltip="MM3: Place a charged Manticore (melee-range-mage) by dragging onto the map. Toggle charged/uncharged by right clicking"
              />
              <DraggableUnitButton
                mode={4}
                extra="Mmr"
                overlay={
                  <ManticoreOverlay order={["melee", "mage", "range"]} />
                }
                image="./manticore.png"
                borderColor="purple"
                tooltip="MM3: Place a charged Manticore (melee-mage-range) by dragging onto the map. Toggle charged/uncharged by right clicking"
              />
              <DraggableUnitButton
                mode={4}
                extra="rMm"
                overlay={
                  <ManticoreOverlay order={["range", "melee", "mage"]} />
                }
                image="./manticore.png"
                borderColor="purple"
                tooltip="MM3: Place a charged Manticore (range-melee-mage) by dragging onto the map. Toggle charged/uncharged by right clicking"
              />
              <DraggableUnitButton
                mode={4}
                extra="mMr"
                overlay={
                  <ManticoreOverlay order={["mage", "melee", "range"]} />
                }
                image="./manticore.png"
                borderColor="purple"
                tooltip="MM3: Place a charged Manticore (mage-melee-range) by dragging onto the map. Toggle charged/uncharged by right clicking"
              />
              {/* 2 placeholder units on the right */}
              <div style={{ width: 64, height: 64 }}></div>
              <div style={{ width: 64, height: 64 }}></div>
            </div>
          )}
        </div>
      </div>

      <div className="frame">
        <button
          onClick={() => lineOfSight?.togglePlayerLoS()}
          aria-label="Show the currently selected unit's Line of Sight"
          data-microtip-position="bottom"
          role="tooltip"
        >
          Toggle LoS
        </button>
        <button onClick={() => lineOfSight?.copySpawnURL()}>
          Copy Spawn URL
        </button>
        <button
          id="copyReplayUrlButton"
          disabled={!canSaveReplay}
          onClick={() => lineOfSight?.copyReplayURL()}
          aria-label="Copy the current tick diagram as replay (or select a segment). Max 32 ticks"
          data-microtip-position="bottom"
          role="tooltip"
        >
          Copy Replay URL
        </button>
        <div>
          <input
            type="checkbox"
            checked={lineOfSight?.fromWaveStart ? true : false}
            onChange={(e) => lineOfSight?.setFromWaveStart(e.target.checked)}
            aria-label="NPCs will not attack for 3t after wave start, cannot move on the first tick, have melee distance second tick"
            data-microtip-position="bottom"
            role="tooltip"
          />
          <span>From wave start</span>
        </div>
        <div>
          <input
            type="checkbox"
            checked={lineOfSight?.mantimayhem3 ? true : false}
            onChange={(e) => lineOfSight?.setMantimayhem3(e.target.checked)}
            aria-label="Mantimayhem 3: Manticores can have random orb attack orders"
            data-microtip-position="bottom"
            role="tooltip"
          />
          <span>Mantimayhem 3</span>
        </div>
        <div>
          <input
            type="checkbox"
            value={lineOfSight?.showVenatorBounce ? "true" : "false"}
            onChange={(e) => lineOfSight?.setShowVenatorBounce(e.target.checked)}
            aria-label="Mouse over an NPC to show nearby NPCs that a Venator bow will bounce to"
            data-microtip-position="bottom"
            role="tooltip"
          />
          <span>Venator</span>
        </div>
      </div>
      {lineOfSight && uiState && <SolverPanel los={lineOfSight} ui={uiState} notify={setNotice} />}
      <div className="frame play-frame">
        <span id="replayIndicator">
          {currentReplayLength && uiState?.playbackLength === null ? (
            <strong>
              <span style={{ color: "#FF0000" }}>
                Replay: Tick {replayTick} / {currentReplayLength}
              </span>
            </strong>
          ) : null}
        </span>
        Controls:
        <button
          onClick={() => lineOfSight?.reset()}
          title="hotkey: down or mousewheel up"
        >
          &laquo; Reset
        </button>
        <button
          onClick={() => lineOfSight?.toggleAutoReplay()}
          id="replayAutoButton"
          hidden={currentReplayLength === null && uiState?.playbackLength === null}
        >
          {isReplaying || uiState?.isPlaying ? "Pause" : "Play"}
        </button>
        <button
          onClick={() => lineOfSight?.step(true)}
          title="hotkey: up or mousewheel down"
        >
          Step
        </button>
        <button
          disabled={!uiState?.hasNpcs}
          onClick={() => {
            if (lineOfSight?.randomiseSpawns() === false) {
              setNotice("There aren't enough unblocked spawn tiles for all NPCs.");
            }
          }}
        >
          Randomise Spawn
        </button>
      </div>
      <canvas
        ref={handleCanvas}
        onSelect={() => false}
        onContextMenu={(e) => lineOfSight?.onCanvasRightClick(e)}
        onPointerDown={(e) => lineOfSight?.onCanvasMouseDown(e)}
        onPointerUp={(e) => {
          lineOfSight?.onCanvasMouseUp(e);
          handleMaybeDrop?.();
        }}
        onDoubleClick={(e) => lineOfSight?.onCanvasDblClick(e)}
        onWheel={(e) => lineOfSight?.onCanvasMouseWheel(e)}
        onPointerMove={(e) => lineOfSight?.onCanvasMouseMove(e)}
        onPointerLeave={() => lineOfSight?.onCanvasMouseOut()}
      />
      <div className="notice" role="status">{notice && <span>{notice}</span>}</div>
      <p className="footer">
        Based on{" "}
        <a href="https://ifreedive-osrs.github.io/">ifreedive's tool</a> which
        is in turn based on some code from{" "}
        <a href="https://bistools.github.io/inferno.html">Backseat's tool</a>,
        adapted by{" "}
        <a href="https://github.com/Supalosa/osrs-colosseum">Supalosa</a> for
        Colosseum.{" "}
        <a href="https://github.com/Supalosa/osrs-colosseum/issues">
          [Issue tracker]
        </a>
      </p>
    </>
  );
}

type UnitButtonProps = {
  onMouseDown?: MouseEventHandler;
  onClick?: MouseEventHandler;
  image: string;
  overlay?: React.ReactNode;
  borderColor: CSSProperties["color"];
  tooltip: string;
  width?: number;
  height?: number;
};

const UnitButton = ({
  onMouseDown,
  onClick,
  image,
  overlay = null,
  borderColor,
  tooltip,
  width = 64,
  height = 64,
}: UnitButtonProps) => {
  return (
    <button
      className="UnitButton"
      onMouseDown={onMouseDown}
      onClick={onClick}
      style={{ borderColor, width, height, textAlign: "center", padding: 0 }}
      aria-label={tooltip}
      data-microtip-position="bottom"
      role="tooltip"
    >
      {overlay && <div className="overlay">{overlay}</div>}
      <img src={image} height="50" draggable="false" />
    </button>
  );
};

export default App;
