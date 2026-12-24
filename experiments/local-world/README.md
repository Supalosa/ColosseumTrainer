# Fortis Colosseum in the Java client

## RuneLite desktop and the original game loop

Build from this directory with Node 20, Python 3, a JDK (tested with JDK 21),
the trainer's npm dependencies, and the adjacent `osrs-sdk` checkout with
its dependencies installed. The local RuneLite 1.13.1 JARs are in the
sibling `runelite-repository2` directory. Pass its absolute path as the
first argument to the build script to use another copy.

```sh
bash desktop/build.sh
node serve.cjs
```

Open [RuneLite in Chromium](http://127.0.0.1:8128/desktop.html). Allow a
few minutes for the first load. The client enters Fortis automatically
with a local player named Trainer. [Title screen](http://127.0.0.1:8128/desktop.html?title=1)
opens the same client without a session. Both paths disable account login.

Click the floor or minimap to move. Toggle the boot orb to run. Use the
scroll wheel to zoom and the arrow keys to turn the camera. Click a shark
to eat, or try Protect from Melee on the prayer tab. The second inventory
row has a Twisted bow, Dragon defender, Amulet of fury and Blade of saeldor.
Click a piece to equip it, or click a worn item to put it back in the
inventory. Equipping a two-handed weapon also removes the defender.

The client renders the fixed 765×503 layout inside the RuneLite window.
The launcher loads RuneLite's own 16-point `runescape.ttf` directly from
the JAR so CheerpJ doesn't substitute another font. Click the gear beside a plugin
to edit its settings and the back arrow to return to the list. GPU settings
such as draw distance remain editable. The GPU on/off switch stays locked
because destroying the graphics context can crash the CheerpJ display.
Close the tab to release it.

The sidebar uses RuneLite's normal plugin defaults and saved settings.
Search for **Animation Smoothing** and flip its switch to enable it.
Plugins that rely on online services, such as Hiscores, cannot fetch data
in this session. The launcher does not load external Plugin Hub plugins.

### How world entry works

1. `desktop/OfflineDesktop.java` replaces RuneLite's network-dependent
   launcher. It supplies local parameters and initializes RuneLite's Guice
   module, ClientUI and the original game thread. At build time,
   `desktop/tools/PluginIndex.java` discovers the bundled plugins in the
   client JAR. RuneLite 1.13.1 registers all 129 standard plugins. Its
   developer-only Developer Tools plugin needs classes absent from the
   release API JAR. Neither client JAR is patched.
   `LockedGpu.java` uses RuneLite's GPU renderer with
   lifecycle overrides and disables its switches in the list and settings.
2. `desktop/pack.py` reads the disk store at
   `../../../osrs-sdk/.cache-render/openrs2/2671/cache` (override with
   `DESKTOP_CACHE`). `CacheSocket.java` answers JS5 requests from the
   local indexed pack. Keep the generated 183 MiB pack private. This
   revision 240 cache loads in the revision 241 client. RuneLite warns
   about mismatched overlays for scripts 84 and 223 and uses cache scripts.
3. Each tab runs `server.js?desktop` in a dedicated Web Worker. The
   `osrs-sdk` world supplies the spawn and initial state, then ticks every
   600 ms once the native UI is ready. `LocalWorld.java` runs on the
   client thread. At the title screen, `WorldEntry.java` hands the local
   spawn and normal region rebuild to the client's post-login routines.
   The client loads the nine map squares around 7216, builds the scene
   and transitions to LOGGED_IN itself.
4. `WorldTransport.java` provides an in-memory socket. `WorldSession.java`
   supplies the individual packet types, lengths and bodies to the original
   handlers. The first player update supplies equipment and appearance.
   `GameInterfaces.java` sends the fixed layout (548), all 14 tabs, chatbox
   and minimap via the native interface resync handler. The client runs its
   widget scripts, animates the player and interpolates movement.
5. `ClientActions.java` reads the client's typed movement and widget packets
   as the packet writer queues them. It translates recognized fields into
   worker commands. The in-memory socket discards the combined byte stream.
   `desktop/worker.ts` applies actions to the SDK player and includes changed
   gear, appearance, prayer state, movement and energy in the tick response.
   Inventory and equipment clicks are checked against the current loadout.

The worker uses the SDK's `World.tickWorld()` loop and a small `Arena`
region in `server.ts` with the trainer's collision data. The full trainer
encounter scripts and combat waves aren't loaded. This single-player
session also omits social features, accounts, chat delivery and general
item and spell interactions.

No live game connection or credentials are used. RuneLite HTTP calls fail
locally, so prices and stats can produce warnings. Browser audio was
unavailable in testing. See the hosting notes below for the external
CheerpJ runtime and initial GPU library download.

### Startup cache

The desktop build copies `client-1.13.1.jar` and the other JARs from
`runelite-repository2`. The browser reads them from the local server.
On the first visit it also loads a 40 MiB `cache.seed` containing startup
archives. CheerpJ stores these in the client's normal disk cache under
`/files/desktop`. The launcher replaces the seed when its contents change
and leaves preferences and plugin settings alone.

`desktop/assets.mjs` stores the JARs, `cache.idx` and the 256 KiB pages
of `cache.pack` that the client reads in browser Cache Storage. Each load
checks `desktop/assets.json` for changed content hashes. Recompiling the
launcher preserves unchanged assets. Clearing site data or switching
origins resets this benefit. When storage is unavailable the browser can
still read the assets from localhost.

The header shows how many bytes of these assets came from browser Cache
Storage and how many came from localhost. It excludes the Java runtime
and reads from the client's disk cache. The archive count measures in-tab
JS5 requests. New areas and background loading can fetch additional pages.

To try a matching revision 241 disk store, set `DESKTOP_CACHE` to the
directory containing `main_file_cache.dat2` and the indexes and run
`bash desktop/build.sh`. Run the desktop checks below before switching
the default. Interface IDs and menu actions depend on the cache version.
The build reads the source store without modifying it.

### Desktop checks

After Java or page changes run `bash desktop/compile.sh`. Rebuild the worker
with `node build-worker.cjs`. Use the worker check for a deterministic
offline simulation. With the local server running, use the browser checks
to verify the native HUD, running, equipment, food, prayers, GPU lock,
title-screen sign-in guard, Animation Smoothing and plugin settings.
The startup check uses a fresh
Chromium profile and reloads once to detect repeated asset transfers.

```sh
node desktop/check-worker.cjs
export PLAYWRIGHT_MODULE="$PWD/../../../arena-visual-check/node_modules/playwright"
node desktop/check-startup.cjs
node desktop/check.cjs
node desktop/check.cjs --title
```

## Earlier Colosseum prototype

Both pages can be built into the same `out/` and served together.
The earlier prototype has its own renderer setup and limited control bar.

```sh
bash build.sh
node serve.cjs
```

Open http://127.0.0.1:8128/ or http://127.0.0.1:8128/native.html in Chromium.
Click the arena floor to walk. Right-drag to orbit, scroll to zoom and use
the RuneLite sidebar to toggle GPU or change overlays. Reload to fit a resized window.
Use Hit −12, Eat shark and Protect melee to exercise the simulation.
Hover over the control hints for decoded stats, packet counts, target tile
and the actor's interpolated location in client units.

### Prototype inputs

- The trainer's installed dependencies and generated `public/osrs-assets` for
  the equipped player. The sibling `osrs-sdk` checkout provides its pose loader.
- Local RuneLite 1.13.1 JARs in the sibling `runelite-repository2` directory.
  Pass an absolute path to `build.sh` for another copy of these same versions.
- OpenRS2 2437 (revision 236) in `.cache-render/openrs2/2437/cache`, including
  the supplied XTEA file. Override with `CACHE_DIR` for another copy.
- The sibling `osrscachereader` and `Old-School-RuneScape-Cache-Tools/lib`
  directories. Override with `OSRS_CACHE_READER_PATH` and `CACHE_LIB_DIR`.

## Hosting both builds

Keep the generated `out/` private. It contains client binaries and cache assets.
The server listens on localhost and supports byte ranges. The page downloads
CheerpJ 5.1 from Leaning Technologies. It requires no browser extension or
local JVM on the viewing device. For a self-hosted CheerpJ 5.1 distribution,
set `CHEERPJ_HOME` to its public web directory containing `loader.js` before
starting serve.cjs. This option serves the runtime at /runtime and removes
the external runtime origin from each Java page's connection policy. It
requires a distribution configured for local hosting. Only the hosted
runtime was available for the Chromium tests.

## Prototype browser-local session

The Java client JARs are unchanged. There is no account, world selection,
remote game connection or JS5 connection. Each tab owns a dedicated worker.
Its script response forbids network connections and permits local scripts.
The default browser page still needs the CheerpJ runtime on cold startup.
The initial GPU library download during build is also external.

1. `build-worker.cjs` bundles the sibling SDK's World, Region, Player,
   collision, food and prayer code. `headless.ts` supplies no-op UI and
   audio services. The worker uses the trainer collision outline in
   `arena.js`, advances World.tickWorld every 600 ms and transfers binary
   ArrayBuffers. The older `world.js` only serves the optional WebGL demo.
2. `packets.ts` emits the initial local player and empty remote slots.
   `LocalSession.login` passes these to the client player decoder and binds
   the player to the prepared WorldView. No login credentials are requested.
3. The worker sends one fixed 115-byte envelope per tick. In order it contains
   two skill updates, a prayer varp, a full 28-slot inventory and a player
   movement update. The page base64-encodes bytes only for CheerpJ interop.
   Java queues complete envelopes in order because movement uses deltas.
4. `LocalTransport` implements the injected client's abstract socket.
   The local framing layer supplies packet type and length. The original
   client packet pump reads each body from memory and runs its own handlers.
   The demo reads hitpoints, prayer points, active prayer, items and player
   location back from the RuneLite API. Client events go to the plugin
   event bus and the host emits GameTick after each complete update.
5. `Engine` calls the client's cycle and draw routines separately. The native
   actor update and movement routines advance on 20 ms cycles, including
   catch-up cycles when rendering takes longer. The rendered model follows
   the resulting position and orientation.

### Remaining differences from a logged-in client

The prototype runs selected gameplay routines from an offline outer loop.
State 1000 keeps the normal online bootstrap inactive. The stock logged-in
loop, region rebuild and widget scripts are still outside this path. The
worker currently accepts semantic commands from the demo camera and header.
Native outbound socket writes fail closed. Only one local walking player,
a single region, four sharks and Protect from Melee are modelled.

### Prototype rendering and simulation

- `nativeprobe/prepare-cache.sh` reads the local disk cache with the supplied
  key for region 7216. It packs raw map, location, material, object definition
  and model files into `region.pack`. Keys and the full cache stay outside the
  web root. The browser reads the slice instead of opening the disk cache or
  contacting a JS5 server.
- `Engine.java` boots the injected client's AWT canvas and runs its cycle and
  frame methods on a dedicated thread. An offline loop supplies a RuneLite
  frame callback. The desktop launcher, login and normal world streaming
  are skipped. No signed client JARs are modified.
- `NativeScene.java` builds a client WorldView and Scene for all four planes.
  `Objects7216.java` converts revision 236 definition model IDs to the
  revision 241 layout. The client decodes, rotates and lights the object models.
  Both renderers use the same scene traversal.
  Terrain shading and transparent materials are approximate. Outside this
  region the background is black.
- `export-player.ts` bakes the trainer's equipped idle and walking poses.
  `Avatar.java` reconstructs native client Models. The cape uses sampled face
  colours. The player model and pose selection are still supplied locally.
- `Sidebar.java` uses the client's Swing PluginListPanel and PluginListItem
  with session-only pins. The native experiment runs RuneLite's bundled
  FPS Control and GPU plugins and five local plugins through its PluginManager.
  Toggle FPS Control to show or hide the counter in the upper right.
- `PluginHost.java` wires the supported plugins to the shared EventBus,
  Scheduler, ConfigManager, OverlayManager and DrawManager. Lifecycle
  changes run on Swing's event thread. The host provides explicit bindings
  for this RuneLite build. Arbitrary desktop plugins, external plugin
  discovery and account-backed settings are unsupported. The browser may
  discard a closing tab before its pagehide cleanup runs.

After Java-only changes run `bash nativeprobe/compile.sh`. Rebuild the worker with `node build-worker.cjs`. Run the smoke test
while serving with the workspace Playwright installation.

```sh
bash nativeprobe/test-session.sh
bash nativeprobe/test-lifecycle.sh
PLAYWRIGHT_MODULE="$PWD/../../../arena-visual-check/node_modules/playwright" node nativeprobe/check.cjs
```

The session test runs the worker with a deterministic local clock and pipes
its bytes into the Java client. It checks 100 packet reads, eight movement
directions, a blocked pillar, inventory consumption and prayer drain.
The lifecycle test covers idempotent start and stop, event and scheduler cleanup,
startup failure rollback, restart and unload. The browser test toggles the
bundled FPS plugin twice and checks PluginChanged counts and overlay
registration. It then disables network access and checks food, prayer,
interpolated click movement, orbit and zoom. It also verifies
that the browser fetched the raw region pack without requesting Three.js
or the old scene mesh. A CheerpJ class-loader JIT warning occurred during
testing without preventing rendering. For comparison the earlier WebGL
experiment can be built with `BUILD_WEBGL=1 bash build.sh` at `/webgl.html`.

## GPU rendering in the earlier prototype

The earlier prototype at `/native.html` starts in software mode. Click GPU under Follow player in the
sidebar. Open http://127.0.0.1:8128/?gpu=1 to start with GPU enabled, or
http://127.0.0.1:8128/?gpu=force to lock it on and report a startup failure
if the GPU plugin cannot initialize. The header shows the current renderer.
These settings select the RuneLite plugin. The browser chooses the WebGL device.

The first build downloads pinned CheerpJ WASM libraries for LWJGL, rlawt,
OpenGL and X11. Run `bash nativeprobe/gpu-libs.sh` to refresh them.
The offline game loop supplies the extended scene and texture provider, queues
startup on the client thread and calls the bundled GPU plugin's loadScene,
swapScene and draw callbacks. The animated player uses a temporary model.

GpuSession retains one GL context and the scene buffers until the page closes.
Destroying the context on each stop closes CheerpJ's X11 connection and can
crash the browser renderer. Disabling the plugin instead detaches its callbacks
at a frame boundary and hides the retained GL surface above the software canvas.
The surface selector in native.html depends on CheerpJ 5.1's canvas layout.

The Chromium tests use SwiftShader, so they verify the rendering path,
movement, frame delivery and context reuse without measuring hardware speed.

```sh
export PLAYWRIGHT_MODULE="$PWD/../../../arena-visual-check/node_modules/playwright"
node nativeprobe/check-gpu.cjs
node nativeprobe/check-gpu.cjs --force
```
