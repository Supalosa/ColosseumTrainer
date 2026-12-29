import { useEffect, useRef, useState } from "react";
import type { Tool, LineOfSight } from "./lineOfSight";
import { MAX_ITEMS } from "./lineOfSight";
import { NPC_TYPES } from "./constants";
import { buildProblem, DEFAULT_SETTINGS, npcName, overlapChoices, timeLimit } from "./problem";
import type { Settings } from "./problem";
import type { Outcome, Reply } from "./runSolve";
import type { Coordinates } from "./types";
import { useSolver } from "./useSolver";
import { decodeURL } from "./utils";

type Ui = { layout: string; tool: Tool; playbackLength: number | null; playbackTick: number };

/** A layout and settings worth starting from. Ends are per NPC, in link order. */
type Example = {
  name: string;
  link: string;
  items?: Coordinates[];
  ends?: Coordinates[];
  settings?: Partial<Settings>;
};

const EXAMPLES: Example[] = [
  {
    name: "Two javelins, 1 item",
    link: "https://los.colosim.com/?14102.11102.#2567",
    items: [[12, 12]],
    ends: [
      [13, 11],
      [11, 11],
    ],
    settings: { goal: "tiles" },
  },
  {
    name: "Minotaur onto javelin, zero tick loss, no heals",
    link: "https://los.colosim.com/?11082.07075.#2055",
    settings: { weaponSpeed: 5, noHeal: true },
  },
];

const STORE = "colosseum-solver";
type Saved = {
  mobs: { x: number; y: number; type: number; extra: string | null; end: Coordinates | null }[];
  player: Coordinates;
  goalPlayer: Coordinates | null;
  items: Coordinates[];
  settings: Settings;
};

function save(los: LineOfSight, settings: Settings) {
  const saved: Saved = {
    mobs: los.mobs.map((mob) => ({
      x: mob[3],
      y: mob[4],
      type: mob[2],
      extra: mob[7] ?? mob[6],
      end: los.goals.get(mob) ?? null,
    })),
    player: los.stepStartPosition ?? los.selected,
    goalPlayer: los.goalPlayer,
    items: los.items,
    settings,
  };
  try {
    localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {
    // Remembering the layout is only a convenience.
  }
}

function restore(los: LineOfSight): Settings | null {
  try {
    const saved: Saved | null = JSON.parse(localStorage.getItem(STORE) ?? "null");
    if (!saved?.mobs.length) return null;
    const mobs = saved.mobs.map(({ x, y, type, extra }) => {
      const mob = [x, y, type, x, y, 0, extra];
      if (type === NPC_TYPES.MANTICORE && extra) mob.push(extra);
      return mob as LineOfSight["mobs"][number];
    });
    const ends = mobs.map((mob, i) => [mob, saved.mobs[i].end] as const);
    los.load([...mobs], saved.player);
    ends.forEach(([mob, end]) => end && los.goals.set(mob, end));
    los.goalPlayer = saved.goalPlayer;
    los.items = saved.items;
    return { ...DEFAULT_SETTINGS, ...saved.settings };
  } catch {
    return null;
  }
}

const describe = ({ status, ticks, clicks, ms, frames }: Outcome, { minimise, maxTicks }: Settings) => {
  const took = ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
  if (!frames) {
    return status === "limit"
      ? `Ran out of time after ${took} without finding a solve. Fewer NPCs or rules may help.`
      : `No solve exists within ${minimise === "clicks" ? maxTicks : 30} ticks under these rules (checked in ${took}).`;
  }
  const best = status === "optimal" ? "proven best" : "best found before time ran out";
  return `${ticks} ticks, ${clicks} clicks (${best}, ${took})`;
};

export function SolverPanel({ los, ui, notify }: { los: LineOfSight; ui: Ui; notify: (message: string) => void }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [result, setResult] = useState<{ outcome: Outcome; layout: string } | null>(null);
  const [problem, setProblem] = useState("");
  const [link, setLink] = useState("");
  const solvingLayout = useRef("");

  const { solving, start, cancel } = useSolver((reply: Reply) => {
    if ("error" in reply) {
      setProblem(reply.error);
      return;
    }
    setResult({ outcome: reply.outcome, layout: solvingLayout.current });
    if (reply.outcome.frames && reply.outcome.ticks > 0) los.showPlayback({ frames: reply.outcome.frames });
  });

  // The settings a solve was made with are part of what makes it current.
  const key = (s: Settings, layout: string) => JSON.stringify([s, layout]);
  const current = key(settings, ui.layout);

  function run(using = settings) {
    los.stopPlayback();
    los.reset();
    setProblem("");
    setResult(null);
    try {
      const next = buildProblem(los, using);
      solvingLayout.current = key(using, los.getUiState().layout);
      start(next);
    } catch (error) {
      setProblem((error as Error).message);
    }
  }

  function change(patch: Partial<Settings>) {
    cancel();
    los.stopPlayback();
    setProblem("");
    setSettings((old) => ({ ...old, ...patch }));
  }

  function load({ link: url, items = [], ends, settings: patch }: Omit<Example, "name">) {
    cancel();
    const { mobs, playerCoordinates, isFromWaveStart } = decodeURL(new URL(url));
    if (!mobs.length || mobs.some((mob) => !(mob[2] in npcTypes) || !Number.isFinite(mob[0] + mob[1]))) {
      throw new Error("no NPCs");
    }
    const inLinkOrder = [...mobs];
    los.load(mobs, playerCoordinates?.[0] ?? null, isFromWaveStart);
    los.items = items;
    ends?.forEach((end, i) => los.goals.set(inLinkOrder[i], end));
    los.drawWave();
    const next = { ...DEFAULT_SETTINGS, ...patch };
    setSettings(next);
    setProblem("");
    setResult(null);
    return next;
  }

  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    if (los.mobs.length) return;
    const saved = restore(los);
    if (saved) {
      setSettings(saved);
      los.drawWave();
    } else run(load(EXAMPLES[0]));
  });

  // Any edit makes a running solve pointless.
  useEffect(() => {
    if (!booted.current) return;
    if (ui.playbackLength === null) save(los, settings);
    if (solving && solvingLayout.current !== current) cancel();
  }, [current, ui.playbackLength]);

  const pickTool = (tool: Tool) => los.setTool(ui.tool === tool ? "start" : tool);
  const names = los.mobs.map(npcName);
  const choices = overlapChoices(los.mobs[settings.pair[0]], los.mobs[settings.pair[1]]);
  const hasMinotaur = los.mobs.some((mob) => mob[2] === NPC_TYPES.MINOTAUR);
  const shown = result && (result.layout === current || ui.playbackLength !== null) ? result.outcome : null;
  // A pair or overlap that the NPCs on the board no longer allow falls back to one they do.
  const fit = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    const options = overlapChoices(los.mobs[next.pair[0]], los.mobs[next.pair[1]]);
    if (options.length && !options.some(({ tiles }) => tiles === next.overlap)) patch.overlap = options[0].tiles;
    change(patch);
  };
  useEffect(() => {
    const patch: Partial<Settings> = {};
    if (los.mobs.length > 1 && settings.pair.some((i) => i >= los.mobs.length)) patch.pair = [0, 1];
    if (settings.noHeal && !hasMinotaur && los.mobs.length) patch.noHeal = false;
    if (Object.keys(patch).length || (choices.length && !choices.some(({ tiles }) => tiles === settings.overlap)))
      fit(patch);
  }, [ui.layout]);

  const hints: Record<Tool, string> = {
    start: "",
    goal: "Drag an NPC, or yourself, to where it should end. Double-click an end to remove it. Anything without one may end anywhere.",
    item: "Click floor tiles to add or remove items.",
    redx: "Click the NPC you are attacking. It stays put while you are under it; others step randomly.",
  };
  const frame = shown?.frames?.[ui.playbackTick];
  const click = (action = frame?.action) => {
    if (!action) return ui.playbackTick === 0 ? "Start" : "No click";
    if (action.type === "attack") return `Attack ${names[action.mob]}`;
    const { x, y } = (action as { to: { x: number; y: number } }).to;
    const what = action.type === "take" ? "the item on " : "";
    return frame?.shift ? `Shift-click ${what}(${x}, ${y}), under an NPC (2 clicks)` : `Click ${what}(${x}, ${y})`;
  };

  return (
    <>
      <section className="solver" aria-label="Solver rules">
        <div className="solver-row">
          <label>
            Goal
            <select
              id="goal"
              value={settings.goal}
              onChange={(e) => change({ goal: e.target.value as Settings["goal"] })}
            >
              <option value="overlap">Stack two NPCs</option>
              <option value="tiles">Exact end tiles</option>
            </select>
          </label>
          {settings.goal === "overlap" ? (
            <>
              {([0, 1] as const).map((side) => (
                <label key={side}>
                  {side ? "with" : "Stack"}
                  <select
                    id={`pair-${side}`}
                    value={settings.pair[side]}
                    onChange={(e) => {
                      const pair: [number, number] = [...settings.pair];
                      pair[side] = Number(e.target.value);
                      // Picking the other one swaps them.
                      if (pair[0] === pair[1]) pair[1 - side] = settings.pair[side];
                      fit({ pair });
                    }}
                  >
                    {names.map((name, i) => (
                      <option key={i} value={i}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label>
                sharing
                <select
                  id="overlap"
                  value={settings.overlap}
                  onChange={(e) => change({ overlap: Number(e.target.value) })}
                >
                  {choices.map(({ tiles, label }) => (
                    <option key={tiles} value={tiles}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <>
              <button aria-pressed={ui.tool === "goal"} onClick={() => pickTool("goal")}>
                Set end tiles
              </button>
              <button disabled={!los.goals.size && !los.goalPlayer} onClick={() => los.clearGoals()}>
                Clear ends
              </button>
            </>
          )}
          <button aria-pressed={ui.tool === "item"} onClick={() => pickTool("item")}>
            Place items ({los.items.length}/{MAX_ITEMS})
          </button>
          {los.items.length > 0 && <button onClick={() => los.clearItems()}>Clear items</button>}
        </div>

        <div className="solver-row">
          <label>
            Find
            <select
              id="minimise"
              value={settings.minimise}
              onChange={(e) => change({ minimise: e.target.value as Settings["minimise"] })}
            >
              <option value="ticks">fewest ticks</option>
              <option value="clicks">fewest clicks</option>
            </select>
          </label>
          {settings.minimise === "clicks" && (
            <label>
              within
              <select
                id="max-ticks"
                value={settings.maxTicks}
                onChange={(e) => change({ maxTicks: Number(e.target.value) })}
              >
                {[8, 10, 12, 14, 16, 18, 20].map((ticks) => (
                  <option key={ticks} value={ticks}>
                    {ticks} ticks
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Zero tick loss
            <select
              id="speed"
              value={settings.weaponSpeed}
              onChange={(e) => change({ weaponSpeed: Number(e.target.value) })}
            >
              <option value={0}>off</option>
              {[3, 4, 5, 6, 7].map((speed) => (
                <option key={speed} value={speed}>
                  {speed}-tick weapon
                </option>
              ))}
            </select>
          </label>
          <label>
            Weapon range
            <select
              id="range"
              value={settings.weaponRange}
              onChange={(e) => change({ weaponRange: Number(e.target.value) })}
            >
              {Array.from({ length: 10 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i ? i + 1 : "1 (melee)"}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              id="no-heal"
              type="checkbox"
              disabled={!hasMinotaur}
              checked={settings.noHeal}
              onChange={(e) => change({ noHeal: e.target.checked })}
            />
            Minotaur never heals
          </label>
          <label title="Items stay on the floor, so clicking one every tick keeps an NPC still">
            <input
              id="full-inventory"
              type="checkbox"
              disabled={los.items.length === 0}
              checked={settings.fullInventory}
              onChange={(e) => change({ fullInventory: e.target.checked })}
            />
            Full inventory
          </label>
          <label>
            <input
              id="holds"
              type="checkbox"
              checked={settings.holds}
              onChange={(e) => change({ holds: e.target.checked })}
            />
            End position holds
          </label>
        </div>

        <form
          className="solver-row load"
          onSubmit={(e) => {
            e.preventDefault();
            try {
              load({ link: link.trim() });
              setLink("");
            } catch {
              notify("That doesn't look like a los.colosim.com link.");
            }
          }}
        >
          <input
            id="link"
            aria-label="Layout link"
            placeholder="Paste a los.colosim.com link"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
          <button type="submit" disabled={!link.trim()}>
            Load
          </button>
          <select
            id="example"
            aria-label="Examples"
            value=""
            onChange={(e) => run(load(EXAMPLES[Number(e.target.value)]))}
          >
            <option value="" disabled>
              Examples
            </option>
            {EXAMPLES.map(({ name }, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
          <button type="button" aria-pressed={ui.tool === "redx"} onClick={() => pickTool("redx")}>
            Red-x (for Step)
          </button>
        </form>
      </section>
      <section className="solver result" aria-label="Solve">
        <div className="solver-row answer">
          <button id="solve" className="solve" onClick={() => (solving ? cancel() : run())}>
            {solving ? "Stop" : "Solve"}
          </button>
          <span className="outcome" role="status">
            {solving ? (
              <span>Solving… (gives up after {timeLimit(settings)} s)</span>
            ) : problem ? (
              <span className="problem">{problem}</span>
            ) : shown ? (
              <strong>
                {shown.frames && shown.ticks === 0 ? "The layout already meets this goal." : describe(shown, settings)}
              </strong>
            ) : (
              <span>{hints[ui.tool] || "Lay out the start on the board, then press Solve."}</span>
            )}
          </span>
          {shown?.frames && shown.ticks > 0 && ui.playbackLength === null && (
            <button onClick={() => los.showPlayback({ frames: shown.frames! })}>Watch again</button>
          )}
          {ui.playbackLength !== null && <button onClick={() => los.stopPlayback()}>Edit layout</button>}
        </div>

        {shown?.frames && ui.playbackLength !== null && (
          <>
            <div className="ticks">
              {shown.frames.map((f, tick) => (
                <button
                  key={tick}
                  className={`tick ${f.action?.type ?? ""} ${f.shift ? "shift" : ""}`}
                  aria-current={tick === ui.playbackTick}
                  aria-label={`Tick ${tick}${f.action ? `, ${f.shift ? "shift-" : ""}${f.action.type}` : ""}${f.hit >= 0 ? ", hit" : ""}`}
                  onClick={() => los.seekPlayback(tick)}
                >
                  {tick}
                  {f.hit >= 0 && <i />}
                </button>
              ))}
            </div>
            <div className="solver-row caption">
              Tick {ui.playbackTick}: {click()}
              {frame && frame.hit >= 0 ? `, and you hit ${names[frame.hit]}` : ""}
            </div>
          </>
        )}
      </section>
    </>
  );
}

const npcTypes = Object.fromEntries(
  Object.values(NPC_TYPES)
    .filter((type) => type !== NPC_TYPES.PLAYER)
    .map((type) => [type, true]),
);
