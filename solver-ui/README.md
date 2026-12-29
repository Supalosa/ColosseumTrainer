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
- In a solve, running to an item holds the red-x'd NPC until you pick the item up. With "Full inventory" the item
  stays, so clicking it every tick keeps holding.
- Solves are played by the board's own simulation. `src/test/solver.test.ts` checks it against the solver's.
- There is no video export, and links are always copied as los.colosim.com links.

Not supported yet: solving from wave start, letting the solver choose item tiles, and drags under an NPC that is
not red-x'd.

Clicks on a tile or item that an NPC is standing on count as 2, since they have to be
shift-clicks. A solve marks them with `2×` on the tick and `shift` on the board.
