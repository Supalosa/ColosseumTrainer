# Fortis Colosseum in the Java client

From this directory, run the following with Node 20 and a JDK (tested with JDK 21).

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

## RuneLite desktop and the original game loop

Open [the separate desktop page](http://127.0.0.1:8128/desktop.html) to
see the game's own title screen in the RuneLite window. Build it from this
directory with Python 3, the JDK and the local JARs described below. The
same server can host both builds at once.

```sh
bash desktop/build.sh
node serve.cjs
```

Allow one to two minutes on first load. The desktop build uses the disk store in
`../../../osrs-sdk/.cache-render/openrs2/2671/cache` (override with
`DESKTOP_CACHE`). This cache is revision 240, close enough for the revision
241 injected client to reach its title screen. In-game compatibility has
yet to be verified. Keep the generated 183 MiB archive pack private.

- `desktop/OfflineDesktop.java` replaces the network-dependent launcher.
  It supplies local applet parameters, instantiates RuneLite's Guice module,
  ClientUI and PluginManager and starts the original client's own thread.
  Startup waits for the local archive socket and the UI. The injected client
  and RuneLite JARs are unchanged. The page loads 17 bundled plugins and
  opens RuneLite's configuration panel. A basic Swing toggle delegate
  works around a CheerpJ issue in the FlatLaf button skin.
- `desktop/pack.py` reads the store and builds indexed JS5 responses.
  `desktop/CacheSocket.java` serves the requested archive groups in memory
  from local byte ranges. No JS5 service or game server runs on the host.
  CheerpJ runtime delivery and self-hosting are described below.
- Sign-in is disabled. The game consumes no credentials. RuneLite's HTTP
  requests are rejected locally, so item prices and stats can log warnings.
  Audio is unavailable in the tested browser. RuneLite's sidebar remains
  interactive. The desktop path has no worker session, region rebuild or
  server-supplied interface layout yet. The Colosseum page separately
  exercises the local worker and native packet handlers.

To check startup, advancing client cycles, the sign-in guard and sidebar
interaction in a fresh Chromium profile, run this while serving the page.

```sh
PLAYWRIGHT_MODULE="$PWD/../../../arena-visual-check/node_modules/playwright" node desktop/check.cjs
```

## Inputs

- The trainer's installed dependencies and generated `public/osrs-assets` for
  the equipped player. The sibling `osrs-sdk` checkout provides its pose loader.
- Local RuneLite 1.13.1 JARs in the sibling `runelite-repository2` directory.
  Pass an absolute path to `build.sh` for another copy of these same versions.
- OpenRS2 2437 (revision 236) in `.cache-render/openrs2/2437/cache`, including
  the supplied XTEA file. Override with `CACHE_DIR` for another copy.
- The sibling `osrscachereader` and `Old-School-RuneScape-Cache-Tools/lib`
  directories. Override with `OSRS_CACHE_READER_PATH` and `CACHE_LIB_DIR`.

Keep the generated `out/` private. It contains client binaries and cache assets.
The server listens on localhost and supports byte ranges. The page downloads
CheerpJ 5.1 from Leaning Technologies. It requires no browser extension or
local JVM on the viewing device. For a self-hosted CheerpJ 5.1 distribution,
set `CHEERPJ_HOME` to its public web directory containing `loader.js` before
starting serve.cjs. This option serves the runtime at /runtime and removes
the external runtime origin from the native page's connection policy. It
requires a distribution configured for local hosting. Only the hosted
runtime was available for the Chromium tests.

## Colosseum browser-local session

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

For further migration, first supply the region loader with revision-compatible
local archives and validate the base coordinates, collision and player list
before handing over scene creation. Next supply appearance, equipment and
sequence definitions so the client can build and animate its own player
model. The interface loader needs matching widgets, scripts, fonts, sprites
and item definitions before it can open native inventory and prayer tabs.
Route menu actions into the worker as those interfaces come online. Keep
the network-free session test and eliminate each corresponding demo control
after its native replacement passes the same assertions.

## Rendering and simulation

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

## GPU rendering

The default page starts in software mode. Click GPU under Follow player in the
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
