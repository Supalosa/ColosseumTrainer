# Local world simulation

From the trainer root run `npm run build:worker`. The build uses the
adjacent `../osrs-sdk` source checkout. Install its npm dependencies when
working standalone. A project that has both as submodules can supply the
checkouts and dependencies itself.

Deploy `out/server.js` and `out/arena.js` together. The worker imports
`arena.js` relative to its URL. Start it with `server.js?desktop&waves`
for the wave simulation. The worker handles client actions and emits
binary updates. See `simulation/worker-harness.cjs` for an example.

A walk message (`{target: [x, z]}`) can carry `invertRun: true` to walk that
path while run is on, or run it while run is off. The toggle stays as it is.

A Start message (`{wave}`) can carry `preconstructed`, a
`PreconstructedWave` with fixed NPCs, player tile and countdown, to spawn
those instead of the wave's lineup. An invalid one starts the selected wave.
Without `reinforcements`, a countdown wave gets those of the wave whose
opening lineup it matches, and others get none. An NPC with a `spawnTick` joins that
many ticks after the first ones, unless the wave was cleared before. Without an NPC or the warband there from the start, the
layout is invalid. With
`randomReinforcements` those come in at the gate away from the player instead of on their own
tiles. `manticoreFirst` (`r` or `m`) sets what manticores without an `attackPattern` throw first. A countdown
wave has the Fremennik warband unless `fremenniks` is false.

In a Start for Wave 12, `withoutAttacks` lists the Sol Heredit attacks to leave out: `spear`,
`shield`, `triple`, `grapple` and `phases`. With both autos out, he uses the others in any
phase and without a cooldown. Without `phases` he still changes phase with his Hitpoints,
but makes no calls and summons no crystals. Each Start that leaves the field out has every attack.

During Wave 12, `{solPhase: 0-5}` sets Sol Heredit's Hitpoints to where that phase begins
and he calls it with his next action. Going back also removes his sand pools and totem.

A Start message can also carry `tutorial`, the ID of a scripted lesson from
`src/content/colosseum/js/tutorials` to run instead of the wave. A lesson is one file with
its setup and callouts, listed in that folder's `index.ts`. The SDK's
`Tutorial.ts` documents triggers, pauses and conditions. A client draws the
card and targets from the block `simulation/tutorial.ts` adds to each frame
while a card shows, and answers with `{dismiss: <card id>}`. It reports a side tab the
player opens with `{tab: <index>}`, counting as `tabs` there does, and may save the next
key pressed for the tab a card names. It can send
`{tutorialPause: false}` to keep the wave running behind cards.

Add `&setups` to the URL to start players in the first built-in setup of
`simulation/loadouts.ts` instead of the trainer's own gear. With `&catalog`,
`self.catalog` lists the setups, items in bank order and potions. While a wave waits or after
it clears, `{loadout: ids, potions: ids}` puts on a setup, `{spawn: id}` adds an
item, and `{withdraw: id, count}`, `{deposit: slot, item, count}` and
`{removeWorn: true}` work a bank. A setup lists 11 worn items, then 28 carried.

`{paused: true}` stops the clock until `false`. These messages answer on
a port sent with them: `{listTutorials: true}` returns the lessons, then
`{completed: id}` for each one passed. `{replayExport: true}` returns the last
finished wave as `{replay: Replay}`, or `{error}`. `{keyFrame: true}` returns the world
after the next tick, in a frame for a client that shows any other moment, and pauses the
clock there, so the client can show another worker's world and come back. `start` returns a count of the
messages handled, after each one. `simulation/replay-codec.ts` turns a `Replay` into link text and back. The client
names the trainer and turns each layout in it into text first. It may add a `camera`, how the player saw the fight,
which a link keeps but the worker ignores. A worker opened
with `&replay` plays one: see `replayHandler` in `simulation/replay.ts`. Bump `SIM_VERSION` in `simulation/replay.ts` when
the simulation changes.

Run `npm run test:worker` to build and exercise the protocol in Node, without a client.

Pass a different output directory with `npm run build:worker -- /path/to/out`.
Clients live in their own repositories. One that pins the trainer and SDK
should update both pins together when the protocol changes.
