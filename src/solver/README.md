# Wave solver

Finds the quickest inputs that take a Colosseum position to a wanted end state.
It has its own copy of the trainer's movement, line of sight and attack-timing
rules, with no rendering or SDK dependency.

    npm run solve -- '<start link>' '<goal link>'
    npm run solve -- '<start link>' --stack --direct --items '16,12;14,8'
    npm run solve -- '<start link>' '<goal link>' --html replay.html
    npm run solve            # lists every option
    npm run solve:bench

Links are los.colosim.com positions, and printed coordinates match that site.

## How it works

- `arena.ts` compiles terrain, player paths and line of sight into tables.
- `engine.ts` advances one tick. NPC state is one int32 per NPC, held in flat
  arrays, so this file is the natural piece to port to Rust/WASM.
- `solver.ts` searches tick by tick over (NPC state, player tile) and then finds
  the fewest clicks among the quickest routes. Results marked `optimal` or
  `infeasible` are exact. `--direct` results rely on the assumptions documented
  on `Problem.direct`.

A click on a tile or ground item that an NPC is standing on (when you click, not when
you arrive) counts as 2 clicks, because in the game it has to be a shift-click. The
solver therefore looks for tiles past the NPC first. Attacking an NPC is one click.
`--npc-click-cost 1` turns this off. With `--free-items` the item tiles are chosen for
the fewest ticks, so the click count is the best found rather than a proven minimum.

NPCs act before the player each tick, so one NPC update is shared by every move
the player could make. Clip flags that the player erases by running through an
NPC are part of the NPC state; they are what makes stacking possible.

## Not modelled

- The Fremennik warband, reinforcements, damage, deaths and run energy.
- Random wandering. Ending a tick under an NPC that is not red-x'd is illegal.
- `--no-tick-loss 5` only accepts solves where you attack some NPC within 5 ticks of
  the start and exactly every 5 ticks after that, with the next attack still landing on
  time after the end. It assumes your weapon is ready at the start. Range is melee
  unless `--range` is given.
- `--no-heal` only accepts solves where, once you have hit anything but a minotaur,
  every minotaur that is off cooldown can attack you, so it never gets to heal. The
  trainer does not implement the heal itself; it does agree on when the minotaur attacks.
- `--overlap 1,2,3` asks for NPCs 1 and 2 of the link to share exactly 3 tiles.
- The search never ends a tick under an NPC that is not held, because it then steps in a
  random direction. `replay` can still play such routes with the random steps fixed, which
  is worth trying by hand: dragging under an NPC can beat going round it.
- Attacks launched at the player are shown in the output but never optimised.

## Red-x

An NPC on top of you stays put while it is the last NPC you attacked and you are still
attacking or running to a ground item. One item click holds it until the pickup, on the
tick after you arrive; then it is free to move. With `--full-inventory` the pickup fails
and the item stays, so clicking it every tick holds the NPC for as long as you like.
Every one of those clicks is counted. Eating and changing gear also end a red-x, but are
not modelled.

That the hold ends with the pickup is inferred, not confirmed in game. The published
osrs-sdk does not have the item part, so parity tests do not cover it.

## Tests

`tests/parity.test.ts` plays random inputs through the real `WavesRegion` and the
engine side by side. `tests/solver.test.ts` checks that the solver never does
worse than random play. Both need the beta SDK, like the rest of the suite.

There is a browser front end in [`solver-ui`](../../solver-ui).
