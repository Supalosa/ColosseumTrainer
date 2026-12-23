# Colosseum solver UI

The [los.colosim.com](https://github.com/Supalosa/osrs-colosseum) board with a solver panel. It started as a
copy of that repository at `a2386d9`; the solver is imported from [`../src/solver`](../src/solver).

    npm install
    npm run dev      # http://localhost:5173
    npm test
    npm run build    # static files in dist/

Differences from the original board:

- NPC collision follows the game's clip flags, so NPCs can be stacked. Running through an NPC erases its tiles
  until it next tries to move, the red-x'd NPC stays put while you are under it, and any other steps randomly.
- Solves are played by the board's own simulation. `src/test/solver.test.ts` checks it against the solver's.
- Five wall tiles follow the trainer's map (see `src/constants.ts`).
- There is no video export, and links are always copied as los.colosim.com links.

Not supported yet: solving from wave start, letting the solver choose item tiles, and drags under an NPC that is
not red-x'd.
