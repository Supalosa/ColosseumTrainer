/** Wall time at RuneLite's top-level draw callbacks. All writes are on the
 * client thread. Publish only complete windows from within an active wave. */
final class FrameTiming {
    static final FrameTiming INSTANCE = Boolean.getBoolean("fortis.profile") ? new FrameTiming() : null;
    volatile String report = "";
    private boolean active;
    private long start, end, previous, total, scene, afterScene, present;
    long tempTime;
    private long temp;
    private int frames;

    void active(boolean value) {
        if (active == value) return;
        active = value;
        start = end = previous = total = temp = scene = afterScene = present = frames = 0;
        report = "";
    }

    void beginScene() { tempTime = 0; start = System.nanoTime(); }
    void endScene() { end = System.nanoTime(); }

    void finish(long draw, long now) {
        if (!active) return;
        long last = previous;
        previous = now;
        if (last == 0 || start < last || end < start || draw < end) return;
        total += now - last;
        temp += tempTime;
        scene += end - start;
        afterScene += draw - end;
        present += now - draw;
        frames++;
        if (total < 2_000_000_000L) return;
        report = Math.round(1e9 * frames / total) + " FPS · " + ms(total) + " ms"
            + " (before scene " + ms(total - scene - afterScene - present)
            + ", scene " + ms(scene) + " incl. models " + ms(temp) + ", after scene " + ms(afterScene)
            + ", final draw " + ms(present) + ")";
        total = temp = scene = afterScene = present = frames = 0;
    }

    private String ms(long ns) {
        long tenths = Math.round(ns / (100_000.0 * frames));
        return tenths / 10 + "." + tenths % 10;
    }
}
