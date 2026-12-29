# Local world simulation

From the trainer root run `npm run build:worker`. The build uses the
adjacent `../osrs-sdk` source checkout. Install its npm dependencies when
working standalone. Fortis supplies both checkouts and dependencies when
building from submodules.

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
opening lineup it matches, and others get none.

A Start message can also carry `tutorial`, the ID of a scripted lesson from
`src/content/colosseum/js/tutorials` to run instead of the wave. A lesson is one file with
its setup and callouts, listed in that folder's `index.ts`. The SDK's
`Tutorial.ts` documents triggers, pauses and conditions. A client draws the
card and targets from the block `simulation/tutorial.ts` adds to each frame
while a card shows, and answers with `{dismiss: <card id>}`. It reports a side tab the
player opens with `{tab: <index>}`, counting as `tabs` there does, and may save the next
key pressed for the tab a card names. It can send
`{tutorialPause: false}` to keep the wave running behind cards.

Run `npm run test:worker` to build and exercise the protocol without Java.

Pass a different output directory with `npm run build:worker -- /path/to/out`.
The separate Fortis repository owns the Java client, browser runtime,
native launcher and static deployment. Update its trainer and SDK submodule
pins together when changing the protocol.
