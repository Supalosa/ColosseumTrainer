/** Wall time at RuneLite's top-level draw callbacks. All writes are on the
 * client thread. Never mix setup frames with frames from combat. */
final class FrameTiming {
    static final FrameTiming INSTANCE = Boolean.getBoolean("fortis.profile") ? new FrameTiming() : null;
    volatile String report = "";
    private String phase;
    private int wave, sample;
    private long[] intervals = new long[256];
    private long start, end, previous, total, scene, afterScene, present;
    volatile String detail = "";
    long tempTime, sceneHooks, overheadHooks, interfaceHooks, layerHooks, topHooks;
    private long aboveScene, overheads, interfaces, layers, top;
    private long widgetStart, widgetTime, widgets;
    private long temp;
    private long ready,firstZone,submitted;
    private long setup,zonePrep,opaque,alpha;
    private int webglFrames;

    void sceneReady() { ready=System.nanoTime(); }
    void firstZone() {
        if (ready!=0 && firstZone==0) firstZone=System.nanoTime();
    }
    void submitted(long now) { submitted=now; }
    private long tickStart,tickElapsed,frameStart,ticks,framePrep,gap,modelSubmit;
    long submitTime, transferTime, uploadTime, swapTime;
    private long transfers, uploads, swaps;
    private long callbackElapsed,callbacks;
    private int tickCount,cycles;
    void tickHook(long start) { callbackElapsed+=System.nanoTime()-start; }

    void tick() { tickStart=System.nanoTime(); }
    void tickEnd() {
        if (tickStart>0) { tickElapsed+=System.nanoTime()-tickStart; tickCount++; }
        tickStart=0;
    }
    void frame() { frameStart=System.nanoTime(); }

    private int frames, hits, draws;
    int tileHits, tileDraws, tileChanged, tileBackground, tileBypassed;
    private int changes, backgrounds, bypasses, movingFrames;
    private boolean moved;
    private float cameraX, cameraY, cameraZ, cameraPitch, cameraYaw;
    // [current frame, sample total] in nanoseconds. Only count complete frames.
    private final java.util.Map<Class<?>, long[]> overlays = new java.util.LinkedHashMap<>();

    void overlay(Class<?> type, long elapsed) {
        overlays.computeIfAbsent(type, k -> new long[2])[0] += elapsed;
    }

    private String overlayDetail() {
        StringBuilder out = new StringBuilder();
        overlays.forEach((type, times) -> {
            out.append(out.length() == 0 ? " · Scene overlays (ms) " : ", ")
                .append(type.getSimpleName()).append(" ").append(ms(times[1]));
        });
        return out.toString();
    }

    void phase(int wave, String phase) {
        if (this.wave == wave && java.util.Objects.equals(this.phase, phase)) return;
        this.wave = wave;
        this.phase = phase;
        start = end = previous = total = temp = scene = afterScene = present = frames = 0;
        aboveScene = overheads = interfaces = layers = top = widgets = 0;
        hits = draws = changes = backgrounds = bypasses = movingFrames = 0;
        callbacks=callbackElapsed=cycles=tickCount=0;
        setup=zonePrep=opaque=alpha=ready=firstZone=submitted=webglFrames=0;
        ticks=framePrep=gap=modelSubmit=transfers=uploads=swaps=tickElapsed=tickStart=frameStart=0;
        overlays.clear();
        detail = report = "";
    }

    void beginScene(float x, float y, float z, float pitch, float yaw) {
        moved = x!=cameraX || y!=cameraY || z!=cameraZ || pitch!=cameraPitch || yaw!=cameraYaw;
        cameraX=x;
        cameraY=y;
        cameraZ=z;
        cameraPitch=pitch;
        cameraYaw=yaw;
        tempTime = submitTime = transferTime = uploadTime = swapTime = 0;
        ready=firstZone=submitted=0;
        start = System.nanoTime();
    }
    void endScene() {
        sceneHooks = overheadHooks = interfaceHooks = layerHooks = topHooks = 0;
        widgetStart = widgetTime = 0;
        overlays.forEach((type, times) -> times[0] = 0);
        tileHits = tileDraws = tileChanged = tileBackground = tileBypassed = 0;
        end = System.nanoTime();
    }

    // Compare timestamps on a clock that excludes time inside RuneLite.
    // The client paints widgets between overheads and the last interface.
    private long outsideHooks(long now) {
        return now - sceneHooks - overheadHooks - interfaceHooks - layerHooks - topHooks;
    }

    void afterOverheads(long now) {
        widgetStart = outsideHooks(now);
    }

    void afterInterface(long now) {
        if (widgetStart != 0) widgetTime = outsideHooks(now) - widgetStart;
    }

    void finish(long draw, long now) {
        if (phase == null) return;
        long last = previous;
        previous = now;
        long elapsed=tickElapsed,hookTime=callbackElapsed;
        int count=tickCount;
        callbackElapsed=tickCount=0;
        tickElapsed=0;
        if (last == 0 || start < last || end < start || draw < end) return;
        long prep=frameStart>=last && frameStart<=start ? start-frameStart : 0;
        callbacks+=hookTime;
        cycles+=count;
        ticks+=elapsed;
        framePrep+=prep;
        gap+=start-last-prep-elapsed;
        modelSubmit+=submitTime;
        transfers+=transferTime;
        uploads+=uploadTime;
        swaps+=swapTime;
        if (frames == intervals.length) intervals = java.util.Arrays.copyOf(intervals, frames * 2);
        intervals[frames] = now - last;
        total += now - last;
        temp += tempTime;
        scene += end - start;
        if (ready>=start && firstZone>=ready && submitted-submitTime>=firstZone && end>=submitted) {
            setup+=ready-start;
            zonePrep+=firstZone-ready;
            opaque+=submitted-submitTime-firstZone;
            alpha+=end-submitted;
            webglFrames++;
        }
        afterScene += draw - end;
        overlays.forEach((type, times) -> times[1] += times[0]);
        hits += tileHits;
        draws += tileDraws;
        changes += tileChanged;
        backgrounds += tileBackground;
        bypasses += tileBypassed;
        if (moved) movingFrames++;
        aboveScene += sceneHooks;
        overheads += overheadHooks;
        interfaces += interfaceHooks;
        layers += layerHooks;
        top += topHooks;
        widgets += widgetTime;
        present += now - draw;
        frames++;
        if (total < 2_000_000_000L) return;
        java.util.Arrays.sort(intervals, 0, frames);
        long p95 = intervals[(frames * 95 - 1) / 100];
        int slow = 0;
        while (slow < frames && intervals[frames - slow - 1] >= 100_000_000L) slow++;
        long median = intervals[frames / 2];
        if (frames % 2 == 0) median = (median + intervals[frames / 2 - 1]) / 2;
        detail = " · After scene (ms): scene hooks " + ms(aboveScene)
            + ", overhead hooks " + ms(overheads) + ", interface hooks " + ms(interfaces)
            + ", layer hooks " + ms(layers) + ", top hooks " + ms(top)
            + ", widget pass " + ms(widgets) + ", other "
            + ms(afterScene - aboveScene - overheads - interfaces - layers - top - widgets) + overlayDetail()
            + (SceneOverlayTiming.CACHE ? " · Tile cache " + hits + "/" + draws
                + ", changed " + changes + ", background " + backgrounds + ", bypass " + bypasses : "")
            + " · Before (ms) client ticks " + ms(ticks) + ", frame prep " + ms(framePrep)
            + ", between callbacks " + ms(gap) + ", tick hooks " + ms(callbacks) + ", cycles " + cycles + " · Model submit " + ms(modelSubmit)
            + " incl. transfer " + ms(transfers) + " · UI upload " + ms(uploads) + ", swap " + ms(swaps)
            + (webglFrames==frames ? " · WebGL scene (ms) setup "+ms(setup)+", zone prep "+ms(zonePrep)
                +", opaque "+ms(opaque)+", submit "+ms(modelSubmit)+", alpha and finish "+ms(alpha) : "")
            + " · Camera moved " + movingFrames + "/" + frames
            + " · Frame median " + millis(median) + " ms, max " + millis(intervals[frames - 1])
            + " ms, >=100 ms " + slow + "/" + frames;
        hits = draws = changes = backgrounds = bypasses = movingFrames = 0;
        overlays.clear();
        aboveScene = overheads = interfaces = layers = top = widgets = 0;
        callbacks=cycles=0;
        setup=zonePrep=opaque=alpha=webglFrames=0;
        ticks=framePrep=gap=modelSubmit=transfers=uploads=swaps=0;
        report = Math.round(1e9 * frames / total) + " FPS · " + ms(total) + " ms"
            + " (before scene " + ms(total - scene - afterScene - present)
            + ", scene " + ms(scene) + " incl. models " + ms(temp) + ", after scene " + ms(afterScene)
            + ", final draw " + ms(present) + ", p95 " + millis(p95) + " ms, " + frames
            + " frames) · wave " + wave + " " + phase + " #" + (++sample);
        total = temp = scene = afterScene = present = frames = 0;
    }

    private String ms(long ns) {
        // Keep enough precision for frame-weighted benchmark summaries.
        long micros = Math.round(ns / (1000.0 * frames));
        return micros / 1000 + "." + Long.toString(1000 + micros % 1000).substring(1);
    }

    private static String millis(long ns) {
        long tenths = Math.round(ns / 100_000.0);
        return tenths / 10 + "." + tenths % 10;
    }
}
