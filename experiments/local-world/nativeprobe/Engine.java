import java.awt.Graphics;
import java.awt.event.MouseEvent;
import java.lang.reflect.Proxy;
import lab.Bridge;
import net.runelite.api.MainBufferProvider;
import net.runelite.api.hooks.Callbacks;

/** Offline entry to the 1.13.1 injected engine. The identifiers are build specific. */
public final class Engine implements Runnable {
    private final client game;
    private final Runnable tick, render;
    private volatile int ticks, frames, blits;
    private volatile String state = "waiting";
    private volatile boolean stopped;

    public Engine(Bridge bridge, int width, int height, Runnable onTick, Runnable onFrame) {
        game = (client) bridge.client();
        game.setSize(width, height);
        game.xy(width);
        game.fc(height);
        this.tick = onTick;
        this.render = onFrame;
        fz.cw = game;
        game.kz = (Callbacks) Proxy.newProxyInstance(Callbacks.class.getClassLoader(),
            new Class<?>[]{Callbacks.class}, (proxy, method, args) -> {
                switch (method.getName()) {
                case "post":
                    bridge.post(args[0]);
                    break;
                case "postDeferred":
                    bridge.defer(args[0]);
                    break;
                case "frame":
                    render.run();
                    frames++;
                    break;
                case "tick":
                    tick.run();
                    ticks++;
                    break;
                case "draw":
                    if (args.length == 2) return true;
                    if (game.isGpu()) break;
                    Graphics g = (Graphics) args[1];
                    g.drawImage(((MainBufferProvider) args[0]).getImage(), (int)args[2], (int)args[3], game.getCanvas());
                    blits++;
                    break;
                case "error":
                    System.err.println(args[0]);
                    if (args[1] != null) ((Throwable)args[1]).printStackTrace();
                    break;
                case "isRuneLiteClientOutdated":
                    return false;
                }
                if (args != null && args.length > 0 && args[0] instanceof MouseEvent) return args[0];
                return null;
            });
    }

    public void start() {
        Thread thread = new Thread(this, "Client");
        thread.setDaemon(true);
        thread.start();
    }

    public void stop() { stopped = true; }

    public String status() {
        return state + " ticks=" + ticks + " frames=" + frames + " blits=" + blits;
    }

    public void run() {
        try {
            game.yn = Thread.currentThread();
            to.rk = game;
            // State 1000 skips the JS5 transport and account workflow in doCycle.
            // The offline scene is supplied by the RuneLite frame callback.
            client.ct = 691150136;
            au.pm = new vy();
            jw.kk = new cf();
            state = "canvas";
            game.setFocusCycleRoot(true);
            game.vr();
            state = "palette";
            fq.aq(.8);
            game.getRasterizer().resetRasterClipping();
            // The renderer can be slower than the 20 ms game cycle. Advance
            // the client clock separately, bounding catch-up after a pause.
            long next = System.nanoTime();
            while (!stopped) {
                state = "cycle";
                long now = System.nanoTime();
                next = Math.max(next, now - 29*20000000L);
                do {
                    game.dx();
                    next += 20000000L;
                } while (next <= now);
                state = "frame";
                game.afh();
                state = "running";
                long delay = (next-System.nanoTime())/1000000L;
                Thread.sleep(Math.max(1,delay));
            }
            state = "stopped";
        } catch (Throwable t) {
            t.printStackTrace();
            state += " failed " + t;
            for (Throwable cause = t.getCause(); cause != null; cause = cause.getCause()) {
                cause.printStackTrace();
                state += " " + cause;
            }
        }
    }
}
