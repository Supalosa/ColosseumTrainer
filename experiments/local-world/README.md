# Fortis Colosseum in the Java client

## Native JVM launcher

From `experiments/local-world` in WSL, run one of these commands.

```sh
native/run.sh                         # interactive RuneLite window
native/run.sh --lite                  # smaller plugin list
native/run.sh --benchmark             # wave 10 at the default FPS target
native/run.sh --benchmark --uncapped  # wave 10 without the client FPS limit
```

The script uses Windows Node (`node.exe`) and Java with native OpenGL. It
runs the same local wave worker over pipes and reads the local cache pack.
No browser, CheerpJ runtime or HTTP server is required. Close the RuneLite
window to quit. The JVM uses separate profiles under
`%USERPROFILE%\.fortis-trainer` for interactive and benchmark runs.

The first build needs the dependencies below, the local cache described
in this file and the Windows x64 LWJGL 3.3.2 core and OpenGL native JARs in
the sibling `runelite-repository2` directory. Set `RUNELITE_REPO` in WSL for
a different location. Set `FORTIS_JAVA` to a Windows Java executable path to
override Windows JAVA_HOME, RuneLite's bundled JRE or Java on PATH.
After editing shared Java code run `bash native/compile.sh`. After changing
worker code run `node build-worker.cjs`. With the files built you can also
run `node native/launch.cjs` directly from Windows.

Benchmark mode starts wave 10 with aggressive NPCs and double south.
It prints two-second client frame averages during combat and closes after
five samples or defeat. Spawn and damage rolls can vary. The uncapped
flag only applies to the benchmark session. These numbers measure client
draws, not monitor refresh. Offline service warnings for prices and the
world list are expected.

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

The in-game setup panel defaults to wave 10, aggressive NPCs and random
eligible spawns. Use the arrows to select wave 1–11. Toggle **Force double
south** to use the trainer's two southern spawn positions. You can switch
gear, drink potions and activate prayers before clicking **Start**.
Move during the five-tick countdown. Left-click an NPC to attack or
click the floor or minimap to move. **Reset wave** returns to setup.
After victory the next wave is selected. **Retry** restores your starting
loadout after defeat.

The worker uses the trainer's **Waves / Max gear** preset and starting
boosts, with Ranged starting at 112. The last inventory row adds divine
super combat, divine ranging and surge potions. Divine doses cost 10 HP
and have independent 500-tick timers. Surge restores up to 25% special
attack energy with a 500-tick cooldown. The server sends the cooldown in
ten-tick units. Resetting the wave clears all three timers.

Click the prayer orb for the recorded Protect from Missiles and Piety
preset. Rapid Heal halves the health regeneration interval. The special
attack orb and combat tab use the equipped weapon's SDK special attack.
Settings → All Settings opens the client's settings window.
Local scripts handle category navigation. Banking and general account
preferences remain outside the local arena.

The bridge maps seeking arrows, the necklace of rupture, the charged
Venator bow and the Ultor ring to their regular local cache IDs. The [free roam page](http://127.0.0.1:8128/desktop.html?roam=1)
retains the earlier scythe, weapon switches and four sharks. Use the
boot orb to toggle run, the wheel to zoom and a middle-button drag or
the arrow keys to turn.

The game uses the trainer's default tab keys. F1 opens Equipment, F2
Spellbook, F3 Prayer, F4 Inventory and F5 Combat. Click inside the game
after using RuneLite's search field to restore keyboard focus. The host
prevents browser shortcuts for those unmodified keys while logged in.
It also translates a middle drag on the game canvas to the client's
equivalent Alt + primary drag because CheerpJ drops the middle button.

Open **Settings → Display Settings → Game client layout** in the game
sidebar. Each session starts in **Fixed - Classic layout** (765×503).
**Resizable - Classic layout** keeps the two rows of tabs around the
side panel. **Resizable - Modern layout** moves the tabs to the bottom.
Resize the RuneLite window to change the play area in either resizable
mode. Switching preserves the current wave, setup choices and player.

Before plugins load, the browser launcher caches RuneLite's bundled
regular, bold and small fonts at 16 points in Swing. This keeps CheerpJ
from substituting SansSerif in infoboxes, tooltips and other overlays.
Click the gear beside a plugin
to edit its settings and the back arrow to return to the list. GPU settings
such as draw distance remain editable. The GPU on/off switch stays locked
because destroying the graphics context can crash the CheerpJ display.
Close the tab to release it.

[Lite mode](http://127.0.0.1:8128/desktop.html?plugins=lite&profile=1) loads
the original 16 plugins in `desktop/lite-plugins.txt` plus the locked GPU
renderer. This reduces per-frame plugin work in combat. Plugins outside that
list are unavailable in Lite mode. Remove `plugins=lite` to restore the full
sidebar. Switching modes leaves saved plugin preferences in place.

### Experimental WebGL renderer

Run `node export-scene.cjs` from this directory after building the trainer's
region 7216 assets. This generates `out/scene.bin` for the preview. Run
`bash desktop/compile.sh` to refresh the Java callbacks and page. Open
[WebGL preview](http://127.0.0.1:8128/desktop.html?renderer=webgl) and start a wave.
The regular desktop page does not load the extra scene or change renderers.

[Combat preset](http://127.0.0.1:8128/desktop.html?renderer=webgl&plugins=combat)
loads the Lite set plus Stretched Mode, Item Stats, Status Bars, Boosts Information and
Animation Smoothing. The 22 plugins include the locked GPU plugin. RuneLite
still uses your saved settings for these plugins. Remove `&plugins=combat`
to restore the full plugin list.

[WebGL with cached overlays](http://127.0.0.1:8128/desktop.html?renderer=webgl&hud=cache)
can reuse the RuneLite passes under and above the fixed game interface for
up to 50 ms during combat. The game still draws its own widgets and scene
on every frame. The cache checks the background under changed pixels and
refreshes on input, camera changes and server ticks. Open menus, dragging
and resizable layouts bypass it. Hover over Client FPS to see the number of
passes reused this wave. Plugin animations and tooltips can update less
frequently while the cache is active. Remove `&hud=cache` for the standard
preview.

Choose a renderer before each wave. These experiments remove the client
FPS target during combat and return to RuneLite for setup, defeat and retry.
All renderer experiments skip RuneLite 1.13.1's 70 built-in widget positioners
for interfaces absent from the fixed arena layout. The fixed multicombat
indicator and plugin overlays stay registered.

- **RuneLite** runs the original GPU callbacks.
- **No draw** skips rendering. The visible game frame freezes while the simulation runs.
- **Transfer only** packs temporary models and passes them and the HUD to
  JavaScript once per frame. It also leaves the game frame frozen.
- **WebGL preview** draws the exported static arena and animated models
  in WebGL 2, then composites the client's interface. Mouse input passes
  through to the original canvas. The browser counter counts animation
  callbacks with a fresh draw. The client counter counts Java frames.
  Neither counter measures physical monitor presentation.

The preview targets the fixed Fortis arena. It applies RuneLite's tile lighting
to the arena floor on scene or brightness changes. Props keep their baked
colours. Moving models use the client's tints, brightness and fades. Translucent
actor faces draw back to front after solid geometry, including contact shadows.
Static transparency uses mesh order. Texture animation, face priorities, dynamic
scenery and some plugin rendering hooks are still missing. The original GPU
context stays alive for switching back between waves.

Regenerate `scene.bin` after upgrading from the older opacity cutoff. The first
triangle count still describes the legacy viewport mesh. The preview also reads
the faint faces appended to that mesh. Run `node desktop/check-renderer.cjs`
with Playwright available for standalone pixel tests, then run
`node desktop/check.cjs --webgl` against the running server for combat and input.

### Frame measurements

For frame timings, open [wave profiling](http://127.0.0.1:8128/desktop.html?profile=1)
and start a wave. After two seconds with NPCs active, the header shows average
client FPS and milliseconds per frame. Hover over the counter for the breakdown.
The tooltip includes the active renderer, FPS Control limits for focused and
unfocused play, and browser focus. Chrome Performance recordings include these
samples as `Fortis` marks in the Timings track, including in the WebGL preview.
The four intervals run from the previous draw's return to scene start, through
the scene, from scene end to final draw, and through final draw. Model time
inside the scene measures RuneLite's `drawTemp` calls. Final draw includes
interface upload, compositing and buffer swap. These are wall times on the client
thread, including scheduling delays. They do not measure GPU execution or
display refresh. Each new wave starts with an empty sample window.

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
3. Each game session runs `server.js` in a dedicated Web Worker. The
   `osrs-sdk` world supplies the spawn and initial state, then ticks every
   600 ms once the native UI is ready. `LocalWorld.java` runs on the
   client thread. At the title screen, `WorldEntry.java` hands the local
   spawn and normal region rebuild to the client's post-login routines.
   The client loads the nine map squares around 7216, builds the scene
   and transitions to LOGGED_IN itself.
4. `WorldTransport.java` provides an in-memory socket. `WorldSession.java`
   supplies the individual packet types, lengths and bodies to the original
   handlers. The first player update supplies equipment and appearance.
   `GameInterfaces.java` sends the selected root (548, 161 or 164), all 14 tabs, chatbox
   and minimap via the native interface resync handler. The client runs its
   widget scripts, animates the player and interpolates movement.
5. `ClientActions.java` reads the client's typed movement and widget packets
   as the packet writer queues them. It translates recognized fields into
   worker commands. The in-memory socket discards the combined byte stream.
   `desktop/worker.ts` applies actions to the SDK player and includes changed
   gear, appearance, prayer state, movement and energy in the tick response.
   Inventory and equipment clicks are checked against the current loadout.

### Trainer waves

The SDK's `World.tickWorld()` drives both free movement in `Arena` and
combat in the trainer's `WavesRegion`. The headless build uses the trainer's
NPCs, spawn rules, collision, attack timing and reinforcements. It excludes
the trainer renderer, audio, web UI and separate Sol Heredit encounter.
The single-player session also omits social features, accounts, chat
delivery and general item and spell interactions.

`WaveControls.java` attaches the wave controls to the current layout’s HUD.
`ClientActions.java` translates Attack options to stable worker NPC
indices. Each frame appends queued sound IDs and delays, potion timers,
special energy and flags, the weapon spot animation, combat levels, a timer, projectile launches,
a projectile count, NPC snapshots and a three-byte wave, phase and NPC count footer. `NpcPackets.java` and
`ProjectilePackets.java` feed the original client's update handlers.
The client loads models and sequences from the local cache and draws
the actors, health bars, hitsplats and projectiles. Javelin, Shaman, Shadow, Venator and Manticore projectiles use
launch and impact parameters sampled from revision 243 zone packets.
Other projectiles use estimated heights. Manticore charges use native spot animations. Each orb loops
until the worker launches its projectile. Both renderers draw the full-size
cached effects above the actor in firing order from bottom to top. Blue means magic,
green means ranged and red means melee.
Each NPC can display up to four simultaneous hitsplats, including blocks.

No live game connection or credentials are used. RuneLite HTTP calls fail
locally, so prices and stats can produce warnings. Browser audio was
unavailable in testing. See the hosting notes below for the external
CheerpJ runtime and initial GPU library download.

### Startup cache

While loading the map, `GearPreload.java` requests the equipment and
inventory models listed in the initial worker tick. It queues newly
encountered items when an item container changes. `WavePreload.java`
requests the wave NPC models and movement sequences. The setup panel
appears when those poses are ready.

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
The startup check uses a fresh Chromium profile and reloads once to detect repeated asset transfers.

```sh
node desktop/check-worker.cjs
node desktop/check-waves.cjs
node desktop/check-effects.cjs
export PLAYWRIGHT_MODULE="$PWD/../../../arena-visual-check/node_modules/playwright"
node desktop/check-startup.cjs
node desktop/check.cjs
node desktop/check.cjs --waves
node desktop/check.cjs --lite
node desktop/check.cjs --lite --effects
node desktop/check.cjs --lite --layouts
node export-scene.cjs
node desktop/check.cjs --webgl
node desktop/check.cjs --hud
node desktop/check.cjs --combat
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
