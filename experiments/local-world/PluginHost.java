package lab;

import com.google.gson.Gson;
import java.awt.Graphics2D;
import java.awt.Image;
import java.io.File;
import java.lang.reflect.Field;
import java.util.concurrent.*;
import javax.swing.SwingUtilities;
import net.runelite.api.Client;
import net.runelite.api.events.BeforeRender;
import net.runelite.client.config.ConfigManager;
import net.runelite.client.config.RuneLiteConfig;
import net.runelite.client.eventbus.EventBus;
import net.runelite.client.events.PluginChanged;
import net.runelite.client.plugins.*;
import net.runelite.client.plugins.fps.*;
import net.runelite.client.task.Scheduler;
import net.runelite.client.ui.DrawManager;
import net.runelite.client.ui.overlay.OverlayManager;

/** Session-scoped RuneLite services. Only explicitly wired plugins may be added. */
final class PluginHost {
    final PluginManager manager;
    final ConfigManager config;
    final EventBus bus;
    private final Scheduler scheduler = new Scheduler();
    final DrawManager draws = new DrawManager();
    private final OverlayManager overlays;
    private final FpsPlugin fps = new FpsPlugin();
    private final FpsOverlay overlay;
    private volatile int starts, stops;
    private final ScheduledExecutorService tasks = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread thread = new Thread(r, "Plugin scheduler");
        thread.setDaemon(true);
        return thread;
    });

    // These services normally have non-public constructors and Guice bindings.
    static <T> T create(Class<T> type, Object... args) throws ReflectiveOperationException {
        for (var ctor : type.getDeclaredConstructors()) {
            if (ctor.getParameterCount() != args.length) continue;
            ctor.setAccessible(true);
            return type.cast(ctor.newInstance(args));
        }
        throw new NoSuchMethodException(type.getName());
    }

    static void inject(Object target, String name, Object value) throws ReflectiveOperationException {
        Field field = target.getClass().getDeclaredField(name);
        field.setAccessible(true);
        field.set(target, value);
    }

    PluginHost(Client client, EventBus bus) throws Exception {
        this.bus = bus;
        // The local profile has no disk saves or account synchronization.
        var executor = new ScheduledThreadPoolExecutor(1);
        try {
            config = create(ConfigManager.class, "Local", executor, bus, client, new Gson(), null, null, null);
        } finally {
            executor.shutdownNow();
        }
        inject(config, "configProfile", create(Class.forName("net.runelite.client.config.ConfigData"),
            new File("/files/local-world.properties")));
        inject(scheduler, "executor", tasks);
        manager = create(PluginManager.class, false, false, bus, scheduler, config, null, null);
        bus.register(PluginChanged.class, event -> {
            if (event.isLoaded()) starts++; else stops++;
        }, 0);
        var corners = create(Class.forName("net.runelite.client.ui.overlay.SnapCorners"), config);
        overlays = create(OverlayManager.class, config, new RuneLiteConfig(){}, client, null, corners, null, null);
        FpsConfig settings = new FpsConfig(){};
        overlay = create(FpsOverlay.class, settings, client);
        inject(fps, "overlay", overlay);
        inject(fps, "overlayManager", overlays);
        inject(fps, "drawManager", draws);
        inject(fps, "drawListener", create(FpsDrawListener.class, settings));
    }

    javax.swing.JToggleButton install(Sidebar sidebar, Plugin plugin, boolean enabled) throws Exception {
        manager.add(plugin);
        setActive(plugin, enabled);
        return sidebar.entry(plugin, manager.isPluginActive(plugin), on -> {
            try {
                setActive(plugin, on);
                sidebar.error(null);
            } catch (Exception | LinkageError e) {
                e.printStackTrace();
                sidebar.error(plugin.getName() + " failed to switch");
            }
            return manager.isPluginActive(plugin);
        });
    }

    void installFps(Sidebar sidebar) throws Exception { install(sidebar, fps, true); }

    void setActive(Plugin plugin, boolean enabled) throws PluginInstantiationException {
        if (!SwingUtilities.isEventDispatchThread()) throw new IllegalStateException("Expected Swing thread");
        manager.setPluginEnabled(plugin, enabled);
        try {
            if (enabled) manager.startPlugin(plugin);
            else manager.stopPlugin(plugin);
        } finally {
            if (manager.isPluginActive(plugin) != enabled)
                manager.setPluginEnabled(plugin, manager.isPluginActive(plugin));
        }
    }

    int scheduled() { return scheduler.getScheduledMethods().size(); }

    void close() {
        var plugins = new java.util.ArrayList<>(manager.getPlugins());
        java.util.Collections.reverse(plugins);
        for (Plugin plugin : plugins) {
            try { manager.stopPlugin(plugin); }
            catch (PluginInstantiationException e) { e.printStackTrace(); }
            finally { manager.remove(plugin); }
        }
        tasks.shutdownNow();
    }

    void tick() { scheduler.tick(); }
    void beforeRender() { bus.post(new BeforeRender()); }

    void draw(Graphics2D g, Image image, boolean gpu) {
        if (overlays.anyMatch(o -> o == overlay)) overlay.render(g);
        // GpuPlugin.draw completes the frame itself after swapping buffers.
        if (!gpu) draws.processDrawComplete(() -> image);
    }

    String status() {
        return " starts=" + starts + " stops=" + stops + " fps=" + manager.isPluginActive(fps)
            + " overlay=" + overlays.anyMatch(o -> o == overlay);
    }
}
