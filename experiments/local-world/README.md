# Fortis Colosseum in the Java client

## Static browser package for Cloudflare Pages

From the repository root, use the same local SDK, RuneLite JARs, Java
toolchain and OpenRS2 cache as the browser build below. Build locally
before uploading the finished directory.

```sh
npm run build:runelite
npm run package:runelite
python3 -m http.server 8130 --bind 127.0.0.1 --directory dist-runelite
```

Open [setup](http://127.0.0.1:8130/) or [skip setup](http://127.0.0.1:8130/?setup=skip).
With Playwright and Chromium available, run the cold start and reload test
from the repository root in another terminal. Set `PLAYWRIGHT_MODULE` to
the path to Playwright if it is installed outside the project.

```sh
node experiments/local-world/desktop/check-startup.cjs --static
node experiments/local-world/desktop/check-startup.cjs --static --mobile
```

Publish only `dist-runelite/` at the site root. Packaging replaces this
generated directory. It leaves `out/` intact for the local range server.
The static manifest uses SHA-256 filenames for the 256 KiB pack pages
and up to 16 MiB per seed part. The browser assembles and verifies the
seed when its persisted version changes. The graphics libraries load
through CheerpJ’s `/str` mount alongside the JARs, so the site does not
need HTTP byte ranges. Pages applies the cache and
worker headers in `_headers`. The simulation runs in a browser Web Worker.
CheerpJ still loads from its CDN, so the browser needs access to that host.

## Native JVM launcher

For a double-clickable Windows build, run `bash native/package-windows.sh`
from `experiments/local-world` in WSL. The script uses the Windows .NET
Framework C# compiler for a small launcher. Copy the entire `out/Fortis`
folder to a local Windows drive and open `Fortis.exe`. Keep the console
open while playing. Select a wave with the arrows and click **Start**.
Close the game window to quit.

The folder includes the local cache, Java client and simulation worker.
It needs Windows Node.js on PATH and Java as described below. The executable
accepts the same flags as `native/run.sh`.

### Hot reload

Open **Fortis Dev.cmd** to build the current TypeScript simulation and
launch Fortis. The shortcut uses the WSL checkout and Node path recorded
when packaging. Keep the console open. Saving a dependency of `server.ts`
(including imported trainer and SDK code) rebuilds the worker. A successful
reload returns to wave setup with fresh gear and stats. Click **Start** to
retry. The Java window and session XP stay intact. Build errors appear in
the console and the existing simulation keeps running. Closing the game
also stops the watcher.

For an already open interactive client, run `node build-worker.cjs --watch`
from `experiments/local-world` for the in-repo build, or append the path to
the folder containing `Fortis.exe` for a Windows copy. Stop with Ctrl+C.
Benchmarks ignore reloads. Repackage and restart for changes to Java, the
launcher, or packet formats that require client changes.

Run `node build-worker.cjs && node native/check-reload.cjs` to exercise
replacement and failure recovery without opening a window.

### Command line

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
the trainer's `.cache-render/runelite-repository2` directory. Set `RUNELITE_REPO` in WSL for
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
world list are expected from RuneLite services. The game client's separate
world-list widget script uses an in-memory response for the trainer world.
A MalformedURLException from that script is a failure.

## RuneLite desktop and the original game loop

Build from this directory with Node 20, Python 3, a JDK (tested with JDK 21),
the trainer's npm dependencies, and the adjacent `osrs-sdk` checkout with
its dependencies installed. The local RuneLite 1.13.10 JARs are in the
trainer's `.cache-render/runelite-repository2` directory. Pass its absolute path as the
first argument to the build script to use another copy.

```sh
bash desktop/build.sh
node serve.cjs
```

Open [RuneLite in Chromium](http://127.0.0.1:8128/desktop.html). Allow a
few minutes for the first load. The client enters Fortis automatically
with a local player named Trainer. [Title screen](http://127.0.0.1:8128/desktop.html?title=1)
opens the same client without a session. Both paths disable account login.

For Codex Remote’s Computer preview, run `node serve.cjs --preview` and open
[the mobile preview](http://localhost:8129/desktop.html?setup=skip).
This skips setup and keeps the listener on loopback. The computer forwards
CheerpJ 5.1 downloads, including Java byte ranges, so the phone only needs
the preview connection for runtime files. Remove `?setup=skip` to configure
the client. A configured `CHEERPJ_HOME` takes precedence over forwarding.

The default page loads the full plugin set. It uses the
[CheerpJ 5.1 WasmGC preview JIT](https://cheerpj.com/docs/reference/cheerpjInit#wasmgc)
when the browser supports WebAssembly GC. The header identifies this mode.
Use [the JavaScript JIT](http://127.0.0.1:8128/desktop.html?wasmGC=0)
for compatibility. Both engines use the RuneLite GPU renderer.
Existing links with explicit `wasmGC=1` and no `plugins` parameter still
select Lite. Compare [WasmGC Lite](http://127.0.0.1:8128/desktop.html?wasmGC=1&profile=1)
and [JavaScript Lite](http://127.0.0.1:8128/desktop.html?wasmGC=0&plugins=lite&profile=1)
with frame timings enabled.

[GPU only](http://127.0.0.1:8128/desktop.html?wasmGC=1&uncapped=1&plugins=none)
uses `plugins=none` to skip all optional bundled plugins and Plugin Hub.
The trainer still uses RuneLite's GPU renderer, so the status shows
`plugins=1`. Layout and keybind settings remain available. The loading
screen waits for the first scene and wave controls. If progress stops for
20 seconds, Retry loading reloads the page without clearing the cache.

[Full WasmGC](http://127.0.0.1:8128/desktop.html?wasmGC=1&plugins=full&uncapped=1)
starts the GPU and configuration panel before loading the map. The remaining
enabled bundled plugins start in one Swing task after the local player and
interface are ready. This avoids a stall during map loading. These plugins
can miss initial login, map and player update events. Use `wasmGC=0` if a
plugin needs the original startup order on reload.

The WasmGC launcher runs `WasmDesktop.main` and polls from Java. CheerpJ
5.1 library mode stalled the client during repeated calls from JavaScript.
After the two Base64 login arguments, WasmGC keeps worker snapshots
binary and reads up to four bytes per native call. The JavaScript library
engine still takes Base64 strings. Run `node desktop/check-wasm-bridge.mjs`
to check queue order, partial words and text delivery.
The bridge sends text and PCM through primitive callbacks and passes cache
pages through temporary files after the usual browser integrity checks.
The bridge mounts verified pages immediately and polls only for pending reads.
After changing the launcher, run `bash desktop/compile.sh`. With the server
running and Playwright available, run `node desktop/check.cjs --wasmgc`
for combat, reset and camera input. Add `--audio` for the sound check.

Click or press a key on the page to enable sound. In CheerpJ, a Java Sound
provider sends the client's mixed PCM output to Web Audio. Sounds from before
the first interaction are discarded. The native launcher uses the system mixer.

The in-game setup panel defaults to wave 10, aggressive NPCs and random
eligible spawns. Use the arrows to select waves 1–12. Toggle **Force double
south** to use the trainer's two southern spawn positions. You can switch
gear, drink potions and activate prayers before clicking **Start**.
Move during the five-tick countdown. Left-click an NPC to attack or
click the floor or minimap to move. **Reset wave** returns to setup.
Clearing waves 1–11 selects the next wave. **Retry** restores your starting
loadout after defeat.

Wave 12 moves you into the inner arena after the countdown. Dodge Sol
Heredit’s spear and shield attacks, avoid sand pools and laser lines, and
time Protect from Melee for the triple attack. During a grapple, click the
item covering the body part Sol calls out in **Worn Equipment**. The click
parries the grapple and keeps the item equipped.

Solar Flare is off by default. Add [`?solarFlare=1`](http://127.0.0.1:8128/desktop.html?solarFlare=1)
or [`?solarFlare=2`](http://127.0.0.1:8128/desktop.html?solarFlare=2)
to practise either recorded tier across waves. This enables damage as well
as the four moving NPCs. Set **Area Sounds** above zero for NPC hit sounds.
See [revision 243 trace notes](TRACE-PARITY.md) for effect timing,
Mantimayhem and the intermission interface.

The worker uses the trainer's **Waves / Max gear** preset and starting
boosts, with Ranged starting at 112. The last inventory row adds divine
super combat, divine ranging and surge potions. Divine doses cost 10 HP
and have independent 500-tick timers. Surge restores up to 25% special
attack energy with a 500-tick cooldown. The server sends the cooldown in
ten-tick units. Resetting the wave clears all three timers.

Drag an inventory item onto another item to swap them, or onto an empty
slot to move it. You can rearrange items during setup and combat. Starting
the wave keeps your layout. Resetting restores the preset.

Wield Obligator from the bottom-right inventory slot. Its five-tick Thrust
starts on an adjacent target and extends three tiles in a straight line.
Each NPC gets one accuracy check and one hitsplat. One, two or three
occupied tiles set its max hit to 100%, 120% or 140%. A successful hit
keeps the highest of two damage rolls, with one extra roll for each of
stab and slash defence that exceeds crush defence. The trainer models
aggressive Thrust with unlimited charges.

With a compatible bow and arrows, charged Dizana’s quiver adds 10 Ranged
accuracy and 1 Ranged strength to its base bonuses. Seeking dragon arrows
raise successful damage rolls below 3 to 3, including both Venator bounces.
Misses still deal zero damage.

Choose **Split** (one drop per skill, the default) or **Combined** (one
total per hit) in the first setup step. Both previews show a magic attack
on the Fremennik warband berserker. Selecting Customizable XP Drops
during import also applies this choice to its grouping preference.

Combat XP drops appear when you launch a successful attack. Click the
**XP** orb beside the minimap to hide or show the drops and counter.
XP continues to accumulate while hidden and across wave resets. Starting
a new client session restores the level-99 starting totals.

Zeal replaces Piety in the prayer book and grants +25% Attack, +28%
Strength and +25% Defence. Click the prayer orb for the recorded Protect
from Missiles and Zeal preset. Rapid Heal halves the health regeneration interval. The special
attack orb and combat tab use the equipped weapon's SDK special attack.
Settings → All Settings opens the client's settings window.
Local scripts handle category navigation. Banking and general account
preferences remain outside the local arena.

The bridge maps seeking arrows, the necklace of rupture, the charged
Venator bow and the Ultor ring to their regular local cache IDs. The [free roam page](http://127.0.0.1:8128/desktop.html?roam=1)
retains the earlier scythe, weapon switches and four sharks. Use the
boot orb to toggle run, the wheel to zoom and a middle-button drag or
the arrow keys to turn.

During setup the browser starts CheerpJ, mounts the client files and
prepares the first two local world packets in parallel. RuneLite loads
bundled plugin classes and builds its UI behind the modal. The footer
shows **Fortis preloaded** when the map, wave models and poses are ready.
You can finish setup at any time. The client holds the initial player update
until the layout, keybinds and selected settings are available. The worker
waits to start its clock until the game interface is ready.

On first launch, choose the starting layout and tab keybinds. **Preset**
enables GPU, Stretched Mode, cyan NPC Indicators true-tile outlines and
Custom Menu Swaps. The Berserker takes priority over the Seer by default.
Choose Seer first to reverse them. The trainer handles both orders locally
with no Hub download. This replaces the NPC Indicators list and the
trainer's custom swap rules. Other plugin preferences stay unchanged.
When revisiting setup, **Keep current** leaves plugin settings alone.

**Import profile** reads a RuneLite Profiles export (`.properties`, up
to 16 MiB) in the browser. No plugins start selected. **Select recommended**
adds Fortis suggestions. Expand **Other plugins** to include more or search
across both groups. **Select enabled** selects every active switch in the
export plus GPU. Review shows selected and skipped plugins. Preferences
for plugins outside the current mode are stored for compatible modes.
Only selected entries pass to RuneLite, via temporary tab storage when
restarting. GPU stays enabled with local map loading and upload threads
locked. GPU-only mode skips the picker.

Ground Markers and Radius Markers include only region 7216. Importing
replaces the corresponding marker lists in this trainer. Inventory Tags
converts legacy Group 1–6 colours into per-item tags. NPC Indicators and
Better NPC Highlight include NPC lists. Account records, notes and the
list of installed plugins are excluded. The wizard can save preferences
for Customizable XP Drops, Colosseum HP Tracker, Better NPC Highlight,
Fortis Colosseum, Radius Markers and Custom Menu Swaps. Install via Plugin
Hub for their full features. Supported keys are listed in `desktop/profile.mjs`.
Reopen **Settings** in the page header to repeat setup. Applying ends
the current run. Skipping leaves the wizard available on next launch.
Use `?setup=skip` for unattended startup. After building, check filtering
with `node desktop/check-profile.mjs` and run `node desktop/check-setup.cjs`
with the local server running and Playwright available. Add `--preset` to test
the preset through wave startup.

Click a tab icon in the wizard and press an unmodified letter, digit,
arrow, Space, punctuation key, F1–F12 or Esc. Delete clears a binding.
The wizard displays the actual shortcut. The native game grid shows the
spare F key used internally for each custom shortcut. The client allows
12 bindings plus Esc across all tabs, including those outside the wizard.
The five icons come from the JS trainer's SDK controlTabs directory.

By default F1 opens Equipment, F2 Spellbook, F3 Prayer, F4 Inventory
and F5 Combat. Click **Keybinds** in the page header to open the in-game
keybind grid, or go to **Settings → All Settings → Controls →
Keybinds**. Assigning a key clears its previous tab. Choose **None** to
unbind a tab or **Restore default keybinds** to return to the trainer
defaults. Changes apply immediately and are saved in browser local storage
for both waves and free roam on the same origin. If storage is blocked,
changes last for the current session.

Click inside the game after using RuneLite's search field to restore
keyboard focus. The host prevents browser shortcuts for assigned,
unmodified function keys while logged in.
It also translates a middle drag on the game canvas to the client's
equivalent Alt + primary drag because CheerpJ drops the middle button.

Open **Settings → Display Settings → Game client layout** in the game
sidebar. The wizard saves the starting layout, initially **Fixed - Classic layout** (765×503).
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
the 17 plugins in `desktop/lite-plugins.txt`, including Animation Smoothing, plus the shared GPU
renderer and GPU (WebGL) switch. An explicitly enabled Stretched Mode also loads in Lite. This reduces per-frame plugin work in combat. Bundled plugins outside
that list are unavailable in Lite mode. Remove `plugins=lite` to restore the full
sidebar. Switching modes leaves saved plugin preferences in place.

[Combat preset](http://127.0.0.1:8128/desktop.html?plugins=combat)
loads the Lite set plus Stretched Mode, Item Stats, Status Bars and
Boosts Information. The 23 plugins include both GPU entries. RuneLite
still uses your saved settings for these plugins. Remove `plugins=combat`
to restore the full plugin list.

### WebGL2 scene port

Open [the browser client](http://localhost:8128/desktop.html?wasmGC=1) and
search for **GPU (WebGL)** in RuneLite's plugin sidebar. Enable it to use the
WebGL2 scene pass. Disable it for **Native GPU**, the default RuneLite path.
The header selector controls the same plugin without resetting the wave.
The **GPU** entry stays enabled because both paths need its context and
share its settings, including anti-aliasing and anisotropic filtering.
The choice applies to the current session. Use
[GPU (WebGL) with profiling](http://localhost:8128/desktop.html?wasmGC=1&renderer=webgl&profile=1)
to start with it enabled. Wait for a full sample after switching before
comparing frame times. With `plugins=none` the URL alone selects the renderer.

The arena frame runs through TypeScript in `desktop/webgl/`. RuneLite
initializes the GL context, texture array, framebuffer, static scene buffers
and UI shader. The bridge shares those resources so switching renderers does
not reload the arena. The first frame and resource changes use RuneLite
setup. Java retains scene loading, visibility callbacks, model animation,
widget painting, interface texture upload, screenshot notifications and
the AWT swap. Nested world views and model skyboxes need RuneLite support.

* `frame.ts`, `scene.ts` and `renderer.ts` set the viewport, camera, reversed
  depth, lighting, fog and texture uniforms and draw visible terrain ranges.
  The build extracts the scene shaders from the pinned 1.13.10 JAR. HSL
  interpolation matches CheerpJ's `noperspective` extension and centroid
  fallback. `WebGLZones.java` registers live static vertex arrays on demand.
  On the single-threaded WasmGC path, `ZoneFrustum.java` uses RuneLite's
  zone visibility hook to reject static bounds beyond the camera's four
  side planes. Zones with dynamic or temporary objects keep the original
  visibility test, as do all remaining candidates.
* `WebGLModels.java` batches the active portions of posed model arrays after
  plugin filtering. WasmGC cannot give a custom native a Java array. A marked
  LWJGL buffer transfer exposes a direct typed view for the duration of
  the call. `dynamic.ts` consumes it before the raw data reaches the GPU.
  `models.ts` projects and sorts faces, computes UVs and packs vertices.
  Models entirely outside one side of the viewport skip face sorting and
  upload. Visibility uses the scene projection, so zoom and resize invalidate
  any cached draw ranges. Identical camera and model packets reuse the last
  uploaded streams.
  `alpha.ts` merges dynamic ranges and static scenery in depth order.
  It retains up to 128 index buffers for transparent scenery. Reuse requires
  the same ordered set of visible models and the same sorting mode. Nearby
  models also require matching camera angles. Check `reusedOrders` and
  `uploadedOrders` on `window.fortisWebGL` for cumulative counts.
* The regular RuneLite overlay renderer still calls each plugin's
  `Overlay.render(Graphics2D)` on `ABOVE_SCENE`. The adapter is shared by all
  plugins on that layer. `WebGLOverlays.java` records paths, polygons, lines,
  rectangles, text and sprites. `overlays.ts` draws them in order with
  clipping and alpha blending before MSAA resolve. Labels reuse Java font
  masks in a texture atlas. Unsupported operations such as custom paints,
  transforms and paths with holes put that operation and later operations
  in the frame on Java2D to preserve ordering. Direct pixel writers such
  as RuneLite's model outlines bypass Graphics2D and stay in Java.
  When WebGL is available, `OverlayFonts.java` caches the three overlay font
  settings until RuneLite reports a settings or profile change. The overlay
  drag hotkey stays live. On a RuneLite upgrade, check whether `OverlayRenderer`
  reads any additional methods on `RuneLiteConfig` and delegate those too.
* `interface.ts` resolves the scene and composites the premultiplied UI
  texture over it. Overheads, widgets, minimap, menus and other overlay
  layers retain their existing positions in that texture. On little-endian
  browsers, a reusable direct buffer transfers the raw pixels. A WebGL pass
  swaps blue and red before widget painting and RuneLite UI scaling. Resize
  frames use the original RuneLite upload.
* In resizable classic mode, `ChatPanel.java` copies the opaque chat backdrop
  one row at a time. Custom sprites, layout changes and drag operations use
  the original drawing path. If every dynamic message is hidden, the draw
  uses an empty list and restores the real children before plugin callbacks.
* RuneLite still computes minimap positions and colours. The WebGL adapter
  caches Java2D's 4-pixel dot sprites and composites them onto the live UI,
  preserving the clip, draw order and background as the map rotates.

With WasmGC and GPU (WebGL) active, `WebGLWarmup.java` prepares opening
animations for the Fremennik warband, Javelin Colossus and Manticore during
setup and countdown. Each sequence starts at frame zero when its data
is available. This includes the Javelin Colossus ranged attack and the
Manticore charge and throw. The warmup uses detached actors and never
submits their triangles to the visible scene. The WebGL uploader retains local models
and recycles buffer storage. Combat uses the real actor positions and
camera for projection, alpha sorting and picking. The pass stops at wave
start even if unfinished. Animation Smoothing uses the same cache limits.
The client rebuilds interpolated legacy poses on every draw, including
between game ticks. Maya sequences use whole frames and remain eligible
for reuse when smoothing is enabled. Append `&warmPoses=0` to disable it.

Start with `?wasmGC=1&renderer=webgl` to warm behind the setup modal.
A temporary viewport runs the scene until the selected layout takes over.
Switching from native GPU later starts warmup when WebGL becomes active.
Check the wizard handoff with `node desktop/check-setup.cjs --webgl --preset`.

Use `node desktop/webgl/compare.cjs --rtx5090 --views` to compare four
stationary camera angles in the setup scene. The test switches from WebGL
to native GPU and back at each angle. It uses `fastMinimap=0` to keep the
same Java minimap on both paths. The default fast map can differ along
the edge of the minimap.

Use `node desktop/webgl/compare.cjs --rtx5090 --opening` with Windows
Chrome to measure the first six seconds of Wave 10 in a fresh browser.
Repeat with `--no-warmup` and a separate `BENCH_DIR` for a control.
Use `--opening --verify` separately to compare live packets against
the saved poses. It samples ten seconds so the Manticore has time to
finish charging. The test checks for live comparisons of all three
prepared attacks when warmup is enabled. Verification runs extra work
on every model and is unsuitable for timing.

Run `node desktop/webgl/compare.cjs --rtx5090 --throughput --smooth` for
three uncapped eight-second WebGL fights with Animation Smoothing enabled.
The first two use a fixed camera and the last holds the right arrow.
`throughput.json` records frame-weighted FPS and renderer counters.
`swapWaitMs` is the average browser scheduling delay per swap from the
start click through the end of sampling. Add `--trace-archives` to record
the unique JS5 group IDs requested in that interval for each fight.
`sustained.json` contains the individual two-second samples. Omit
`--smooth` for the same run with smoothing disabled. Use
`--opening --verify --smooth` to check cached poses against live packets
with smoothing enabled.

Add `--verify-interpolation` to `--throughput --smooth` to check live
animation on the three Fremenniks. Each must show a change in local vertex
positions between renders of the same 20 ms client cycle. This requires
a browser fast enough to render multiple frames per cycle. The check
stops sampling each NPC after its first match and logs it in `cache.log`.

Add `--no-profile` to the throughput command to disable Java frame timing
and the browser chart. The benchmark timestamps consecutive WebGL UI
composites in `composites.json` and checks the reported wave, NPC count,
smoothing, camera movement, focus and renderer state. These timestamps
measure frame submissions. Display refresh can limit visible updates.

To compare model uploaders on the same wave, add `--compare-mesh` to
`--throughput --no-profile --smooth`. The benchmark alternates four-frame
groups in TypeScript, Wasm, Wasm, TypeScript order. The two entries in
each `composites.json` report's `mesh` array record totals for TypeScript
and Wasm respectively. Both paths keep the same camera, NPCs, overlays
and animation settings throughout a fight.

Add `--cpu` to the throughput command to capture the second fight in
`warm.cpuprofile`. Open it in Chrome DevTools' Performance panel to
inspect JavaScript and Wasm call stacks. Run timing comparisons separately
with the profiler off because sampling slows the client down.

Inspect `window.fortisWebGL` for frame starts, terrain draws, model transfers
and reuse, alpha draws, overlay shapes and images, UI frames and any errors.
The integration depends on the pinned plugin fields, buffer layout and
CheerpJ's GL bindings. Recheck those interfaces when upgrading either.

The WebGL model uploader can use an optional Rust kernel for sorted
meshes with standard texture coordinates and no colour override.
Install Rust 1.82 or later and run `rustup target add wasm32-unknown-unknown`
before `bash desktop/compile.sh` to embed the kernel in `webgl.mjs`.
There are no Cargo dependencies or extra browser requests. Builds without
the target use the TypeScript implementation. Check
`window.fortisWebGL.accelerated` during combat for the cumulative number
of uploads processed by the kernel. Run `node desktop/webgl/check-models.mjs --wasm`
to compare the accelerated path with the Java uploader.

After `bash desktop/compile.sh`, run these checks from `experiments/local-world`
with the local server running and Playwright available.

```sh
node desktop/webgl/check-math.mjs
node desktop/webgl/check-models.mjs
node desktop/webgl/check-alpha.mjs
node desktop/webgl/check-overlays.cjs
node desktop/webgl/check.cjs --overlays
node desktop/webgl/check.cjs --sidebar
node desktop/webgl/check.cjs --sidebar --msaa
node desktop/webgl/check.cjs --banded
```

The model test compares production packets with RuneLite's Java uploader.
The overlay test adds a labeled ground marker and NPC hulls and names.
The sidebar test starts in Native GPU, enables GPU (WebGL) in RuneLite,
switches between renderers from the header, compares the resolved scene
before UI composition at two camera angles, and starts wave 10. During
a turn it checks both shaders' camera matrices and looks for vertex arrays
drawn by both programs in one frame. The MSAA run requests 2× anti-aliasing
and checks the sample count during scene rendering.
It permits small differences from animated textures and moving actors.
Only the test uses framebuffer readback.

### Frame measurements

Open [wave profiling](http://127.0.0.1:8128/desktop.html?profile=1).
Once setup is ready, the header shows the renderer drawing the frames, average
client FPS and milliseconds per frame. Hover for the 95th percentile frame
time, stage breakdown, GPU configuration, FPS Control limits and page focus.
Click Chart to see the last 30 samples as stacked frame times. The dashed
lines mark the time budgets for 30, 60 and 120 FPS. Select a bar to inspect a
sample, then Resume live to follow new frames. Click the FPS number to
copy the raw history. The chart groups all NPC highlights under NPC
Indicators and counts model time within the 3D scene. For WebGL samples
with a complete zone pass, expand **3D scene breakdown** to see setup,
zone preparation, opaque drawing, model submission, and transparency
plus scene cleanup. Zone preparation ends at the first visibility check.
Opaque drawing includes visibility, building poses and staging models.
Submission includes the transfer to WebGL. These five times partition
the existing scene total.
A coral mark above a bar flags at least one frame lasting 100 ms or more.
Compare the median and maximum frame times with the page's worst timer
delay and longest main-thread task. The 50 ms timer reports lateness
beyond its scheduled interval. Browser long tasks are reported from 50 ms
upwards when supported. Browser measurements span status updates, so a
pause near the boundary may appear in the adjacent window. They overlap
the frame timings and should not be added to them. Where available, JS
heap shows the browser's estimate of used heap and its limit in MiB.
This estimate omits some native memory and can include other contexts.
Track the tab footprint separately in Chrome Task Manager.

Lite reuses unchanged tile outlines and fills for Ground Markers, NPC
highlights and Tile Indicators. It checks the projected points, style,
clip and underlying pixels each frame. The cache waits until a tile
repeats before copying the pixels. Large opaque outlines skip transparent
areas when replaying. Tile draws reused shows hits over eligible draws.
The copied report counts changed projections or styles, changed backgrounds
and draws that exceed the size or memory budget. The first capture of a
repeating tile is also a miss. Camera movement counts frames where the
scene camera position, yaw or pitch changed. Compare with `&tileCache=0` to disable reuse or enable it
in other modes with `&tileCache=1`.
The WebGL line shows the adapter used during setup when Chrome exposes it.
The header flags known software renderers such as SwiftShader. The URL
parameter `gpu=true` has no effect on Chrome's choice of adapter.
Each sample covers at least two seconds. Changing wave or phase resets the
window. Countdown and active waves without NPCs are excluded.

The second line breaks down the interval from the end of the main scene
to the start of the final GPU draw. It measures RuneLite callbacks for the
scene, overheads, interfaces, layers and top overlays. The scene hook draws
RuneLite's ABOVE_SCENE layer. The named scene overlay times are part of
that hook and include each overlay's positioning and painting. Multiple
instances of one class share a total. The widget pass covers
the time between the overhead callback and the last interface callback,
excluding time in those hooks. Other covers the remaining time. These are
wall times and can include browser scheduling pauses. To distinguish spawn
cost from sustained combat, capture several consecutive active windows.

To compare both JITs on a Windows GPU, start the local server and run these
commands with Windows Node, installed Chrome and Playwright available.

```sh
node desktop/bench-gpu.cjs
node desktop/bench-gpu.cjs --uncapped wasm js
```

Each engine starts in a fresh browser. The benchmark reads the WebGL
renderer from the fixed game canvas and rejects software rendering. It
runs three aggressive double-south wave 10 starts with Lite plugins and
an unchanged camera. Each fight contributes four two-second windows.
Spawn and damage rolls can vary. The summary weights stage times by
frame count. Add `uncapped=1` to the desktop URL to remove the GPU FPS
target during combat while retaining the usual RuneLite overlays.
The GPU settings still show the configured target, which returns on reset.
For [uncapped WebGL combat without the profiler](http://localhost:8128/desktop.html?wasmGC=1&renderer=webgl&uncapped=1&profile=0)
use `uncapped=1&profile=0`. Omit `profile=0` to keep the chart and stage timings.

Browser profiles without an explicit GPU anti-aliasing setting start with
anti-aliasing disabled to reduce frame time. Choose a different value
in the GPU plugin settings to restore multisampling.

In WasmGC, wave setup and combat run CheerpJ 5.1’s X11 swap callback
as a browser task after the scene blit. This avoids a second wait for the
display after the game's frame limiter. The configured FPS target stays
active in setup, including with `uncapped=1`. This relies
on CheerpJ requesting the swap synchronously after the WebGL blit. Hidden
pages and browsers without `scheduler.postTask` keep normal scheduling.
FPS counts client draws. The display can present fewer frames.

The Native GPU path caches the last sorted geometry for each large actor in
`drawTemp`. It compares the live model arrays against snapshots and
invalidates the result when the camera, position, pose or appearance
changes. RuneLite still checks visibility and registers draw ranges on
each frame. This optimization uses private fields of the pinned RuneLite
1.13.10 GPU plugin. If the bindings fail, the trainer disables the cache
and continues with the regular GPU callback.

In uncapped WasmGC combat, the client can draw the same NPC several times
during one 20 ms game cycle. With smoothing off and a stationary camera,
the cache can reuse that cycle’s sorted streams before the client rebuilds
the pose. This relies on revision 243’s temporary object list and draw
order. The original NPC is restored before RuneLite visibility callbacks.
Players and projectiles stay on their usual model generation paths.

Use `uploads=stock` in the URL to disable both geometry caches while keeping
the same frame scheduling. Use `uploads=verify` to rebuild reused poses and
rerun RuneLite's sorter on every hit and compare both vertex streams.
For the benchmark, set the environment variable `UPLOADS` to `stock`,
`cache` (default) or `verify`. Verification adds work to every hit.
Use the stock and cache runs for performance comparisons.

Keep DevTools closed for frame measurements. In a fixed wave 10 setup on
Chrome with WasmGC, attaching the debugger alone dropped the same focused
scene from about 60 FPS to 8–14 FPS. Detaching restored the frame rate. A
Performance trace can also include a long CPU profiler startup pause.

For a comparison, stay in setup for ten seconds, then start wave 10 and
play for ten seconds with the same camera and window size. Click the FPS
readout to copy the last 30 samples as text. If clipboard access is
unavailable, the browser saves `fortis-frames.txt`. The history stays
local to the page. Chrome Performance recordings include the samples as
`Fortis` marks in the Timings track.

The four intervals run from the previous draw's return to scene start, through
the scene, from scene end to final draw, and through final draw. Model time
inside the scene measures RuneLite's `drawTemp` calls. Final draw includes
interface upload, compositing and buffer swap. These are wall times on the client
thread, including scheduling delays. They do not measure GPU execution or
display refresh.

The sidebar uses RuneLite's normal plugin defaults and saved settings.
Search for **Animation Smoothing** and flip its switch to enable it.

### Plugin Hub

In the native window or browser desktop, open **Configuration** and select
the plug icon at the top right. Search for a plugin and click **Install**.
Use the wrench tab to configure or disable it, or **Remove** in the hub to
uninstall it. The active RuneLite profile remembers installations, including
in Lite and combat modes. Use the full client if a bundled dependency is missing.

Opening the hub or restoring installed plugins requires internet access to
`https://repo.runelite.net/plugins/`. RuneLite verifies its version-specific
catalog and checks downloaded JARs. An empty profile starts without contacting
the hub. The shared HTTP client still blocks other services, including Hiscores
and plugin usage counts. Plugins that need live game data or unsupported
client features may not work. Only install plugins you trust. Third-party
code runs inside the client and can use its own network connections on the JVM.

### How world entry works

1. `desktop/OfflineDesktop.java` replaces RuneLite's network-dependent
   launcher. It supplies local parameters and initializes RuneLite's Guice
   module, ClientUI and the original game thread. At build time,
   `desktop/tools/PluginIndex.java` discovers the bundled plugins in the
   client JAR. The full browser profile includes 130 plugins with GPU (WebGL). Its
   developer-only Developer Tools plugin needs classes absent from the
   release API JAR. Neither client JAR is patched.
   `LockedGpu.java` uses RuneLite's GPU renderer with
   lifecycle overrides and disables its switches in the list and settings.
2. `desktop/pack.py` reads OpenRS2 cache 2807 (revision 243) from
   `.cache-render/openrs2/2807/cache` under the trainer root. The build checks the default pack index before
   replacing the previous pack. The local pack uses the client's 16-bit JS5 group format. `CacheSocket.java`
   answers archive requests directly from it. Keep this pack private.
3. Each game session runs `server.js` in a dedicated Web Worker. The
   `osrs-sdk` world supplies the spawn and initial state, then ticks every
   600 ms once the native UI is ready. The worker schedules against monotonic
   deadlines and resets its schedule after a long stall. The browser forwards
   frames on arrival. WasmGC reads frames and forwards actions on the client
   cycle, independently of the status display. Rendering never gates the worker.
   The client spaces updates by at least 480 ms in normal play. When multiple
   snapshots are waiting after a stall, it can recover at 300 ms intervals.
   The status field `tickMs` measures time between end-of-tick packets.
   `LocalWorld.java` runs on the client thread. At the title screen,
   `WorldEntry.java` hands the local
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
the trainer renderer and web UI. The Java client renders Sol and his arena.
The single-player session also omits social features, accounts, chat
delivery and general item and spell interactions.

`WaveControls.java` attaches the wave controls to the current layout’s HUD.
`ClientActions.java` translates Attack options to stable worker NPC
indices. Each frame appends queued sound IDs and delays, potion timers,
special energy and flags, the weapon spot animation, combat levels, a timer, projectile launches,
a projectile count, NPC snapshots and a three-byte wave, phase and NPC count footer. `NpcPackets.java` and
`ProjectilePackets.java` feed the original client's update handlers.
The client loads models and sequences from the local cache and draws
the actors, health bars, hitsplats and projectiles. Each 20-byte projectile
record includes an optional impact graphic. The warband, Javelin, Shaman,
Shockwave, Shadow, Venator and Manticore use launch and impact parameters
from revision 243 zone packets. The client plays sounds embedded in animation
sequences. The worker schedules additional sound effects in 20 ms cycles.

The initial NPC spawn is tick zero. The Berserker, Seer and Archer have
attack slots on ticks 3, 4 and 5 respectively, repeating every six ticks.
Moving skips a slot. Reinforcements arrive at tick 66. Every fifth Javelin
attack marks a tile three ticks after launch and explodes three ticks later.
Move off the marked tile before impact.

Manticore charges use native spot animations. Each orb loops
until the worker launches its projectile. RuneLite draws the full-size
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

The desktop build copies `client-1.13.10.jar` and the other JARs from
`.cache-render/runelite-repository2` into `out/desktop`. The browser reads them from the local server.
On the first visit it also loads a 51 MiB `cache.seed` containing startup
archives. CheerpJ stores these in the client's normal disk cache under
`/files/desktop`. The launcher replaces the seed when its contents change
and leaves preferences and plugin settings alone.

`desktop/assets.mjs` stores the JARs, `cache.idx` and the 256 KiB pages
of `cache.pack` that the client reads in browser Cache Storage. Each load
checks `desktop/assets.json` for changed content hashes. Recompiling the
launcher preserves unchanged assets. Clearing site data or switching
origins resets this benefit. When storage is unavailable the browser can
still read the assets from localhost.

### Changing the Colosseum preload

Edit [desktop/preload.json](desktop/preload.json). Each key is a JS5 archive
number and each list contains group IDs. The default list comes from a
cold visit to Fortis and Wave 10 with the Seer preset on revision 243.

- `setup` warms verified pack pages while Java and the setup wizard start.
  Use a list of groups or `"all"` for a whole archive. A large selection
  increases downloads and time to enter the game.
- `combat` also requests those groups inside Java while loading the arena.
  Use explicit group IDs in client archives 0–22. For example, append a
  model ID to `combat["7"]`. Other useful archives include animations (0),
  skeletons (1) and maps (5). Leave either section as `{}` to skip it.

From `experiments/local-world`, run `(cd out && node ../desktop/manifest.cjs)`
and reload the page. The normal desktop build also runs this step. It
resolves IDs against the current pack index, deduplicates shared pages
and warns about unavailable groups. No cache repack or Java compilation
is needed for list changes.

The browser loads four pages at a time. Game entry waits for the preload
pass. Failed reads can retry on demand. The browser keeps up to 64 MiB of
unused pages in memory and reuses verified pages from Cache Storage on
reload. The title screen skips this stage. Add `&preload=0` to bypass both
lists while keeping the normal map and actor loading checks.

To find more groups, start a fresh browser profile with
`?wasmGC=1&preload=0&traceArchives=1`. Inspect `window.fortisArchiveReads`
in DevTools before and after a wave. It records unique local JS5 requests
by archive, excluding groups already in the Java disk cache. Use
`node desktop/check-preload.mjs` to test selection and caching and
`node desktop/check-startup.cjs --wasmgc --pages` to check browser loads.

The header shows how many bytes of these assets came from browser Cache
Storage and how many came from localhost. It excludes the Java runtime
and reads from the client's disk cache. The archive count measures in-tab
JS5 requests. New areas and background loading can fetch additional pages.
The Java page cache keeps up to 64 MiB of recently accessed pages. A
queued reply holds its backing bytes until the client consumes it.
Eviction leaves Cache Storage intact.

To try a matching revision 243 disk store, set `DESKTOP_CACHE` to the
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
The audio check launches Chromium with audio enabled and measures the signal
at the browser output during quick prayers and the first wave.
The startup check uses a fresh Chromium profile and reloads once to detect repeated asset transfers.

```sh
java -cp 'out/desktop/*' desktop/tools/PluginHubCheck.java
node desktop/check-clock.cjs
node desktop/check-worker.cjs
node desktop/check-waves.cjs
node desktop/check-effects.cjs
node desktop/check-audio.mjs
export PLAYWRIGHT_MODULE="$PWD/../../../arena-visual-check/node_modules/playwright"
node desktop/check-startup.cjs
node desktop/check-startup.cjs --js
node desktop/check-setup.cjs --preset --full
node desktop/check-startup.cjs --wasmgc --plugins=none
node desktop/check.cjs --wasmgc --sidebar
node desktop/check.cjs
node desktop/check.cjs --lite --ticks  # Worker and client intervals over 40 ticks
node desktop/check.cjs --waves
node desktop/check.cjs --lite
node desktop/check.cjs --lite --sol
node desktop/check.cjs --lite --xp
node desktop/check.cjs --lite --effects
node desktop/check.cjs --lite --audio
node desktop/check.cjs --lite --layouts
node desktop/check.cjs --lite --keybinds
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
   ArrayBuffers.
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
that the browser fetched the raw region pack. A CheerpJ class-loader JIT
warning occurred during testing without preventing rendering.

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
