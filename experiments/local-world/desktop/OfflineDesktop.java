import com.google.inject.Guice;
import net.runelite.api.ClientConfiguration;
import net.runelite.api.GameState;
import net.runelite.client.callback.ClientThread;
import net.runelite.client.*;
import net.runelite.client.plugins.PluginManager;
import net.runelite.client.config.ConfigManager;
import net.runelite.client.eventbus.EventBus;
import net.runelite.client.ui.ClientUI;
import net.runelite.client.ui.ClientToolbar;
import net.runelite.client.ui.NavigationButton;
import net.runelite.client.plugins.config.ConfigPlugin;
import net.runelite.client.input.KeyManager;
import net.runelite.client.input.MouseManager;
import java.awt.Font;
import java.awt.event.KeyEvent;
import java.awt.event.MouseEvent;
import javax.swing.SwingUtilities;
import javax.swing.text.StyleContext;
import net.runelite.client.ui.FontManager;
import net.runelite.client.ui.overlay.OverlayManager;
import okhttp3.OkHttpClient;
import java.io.*;
import java.net.*;
import java.util.*;

public final class OfflineDesktop implements ClientConfiguration {
    private final client game = new client();
    private CacheSocket cache;
    private LocalWorld world;
    private volatile String error;
    private PluginManager plugins;
    private NavigationButton settings;
    private final URL base = new URL("http://127.0.0.1/");
    private final Map<String,String> params = Map.of("3","true","4","1","5","1","7","0","10","5","12","301","14","0","15","0","25","241.1");
    public OfflineDesktop() throws Exception {}
    public URL getCodeBase() { return base; }
    public String getParameter(String key) { return params.get(key); }
    public void onError(String error) { this.error=error; stage("Client error " + error); }
    private static void stage(String text) { System.out.println("[desktop] "+text); }

    // Kept separate from start() so the offline title screen can also be
    // inspected without creating a world or starting a worker.
    public void connect(String spawn, String initial) {
        world = new LocalWorld(game);
        world.session.receive(spawn);
        world.session.receive(initial);
    }
    public void receive(String frame) { world.session.receive(frame); }
    public void selectRenderer(String mode) { world.session.probe.selected = mode; }
    public String command() { return world.session.command(); }

    private boolean blockInput() {
        return world == null || !world.ready || world.error != null
            || game.getGameState() != GameState.LOGGED_IN;
    }

    public void start(int pageSize, String seed) throws Exception {
        primeOverlayFonts();
        startClient("/str", pageSize, seed);
    }

    // CheerpJ resolves registered families to SansSerif. Seed Swing's cache
    // before RuneLite's FontManager and FontType remember that fallback.
    private static void primeOverlayFonts() throws Exception {
        var context = StyleContext.getDefaultStyleContext();
        var defaults = context.getStyle(StyleContext.DEFAULT_STYLE);
        // JDK 17 StyleContext.getFont derives matching families from this attribute.
        String key = "FONT_ATTRIBUTE_KEY";
        Object previous = defaults.getAttribute(key);
        try {
            for (String file : List.of("runescape.ttf", "runescape_bold.ttf", "runescape_small.ttf")) {
                try (var input = FontManager.class.getResourceAsStream(file)) {
                    var face = Font.createFont(Font.TRUETYPE_FONT, input);
                    defaults.addAttribute(key, face);
                    int style = file.equals("runescape_bold.ttf") ? Font.BOLD : Font.PLAIN;
                    context.getFont(face.getFamily(), style, 16);
                }
            }
        } finally {
            if (previous == null) defaults.removeAttribute(key);
            else defaults.addAttribute(key, previous);
        }
    }

    void startClient(String cacheRoot, int pageSize, String seed) throws Exception {
        System.setProperty("jagex.userhome",System.getProperty("user.home"));
        System.setProperty("runelite.delaystart","true");
        System.setProperty("jagex.disableBouncyCastle","true");
        game.setConfiguration(this);
        stage("Creating RuneLite services");
        var http = new OkHttpClient.Builder().addInterceptor(chain -> {
            throw new IOException("Offline session");
        }).build();
        var loader = new RuntimeConfigLoader(http) {
            final RuntimeConfig config = new RuntimeConfig();
            public RuntimeConfig get() { return config; }
            public RuntimeConfig tryGet() { return config; }
        };
        var injector = Guice.createInjector(new RuneLiteModule(http,()->game,loader,false,false,true,
            RuneLite.DEFAULT_SESSION_FILE,null,false,true));
        RuneLite.setInjector(injector);
        injector.injectMembers(game);
        if (seed != null) CacheSeed.install(seed);
        stage("Starting client thread");
        game.initialize();
        cache=new CacheSocket(cacheRoot,pageSize);
        vy.rx(au.pm,cache,false,-1901362999);
        var config=injector.getInstance(ConfigManager.class);
        config.load();
        var bus=injector.getInstance(EventBus.class);
        plugins=injector.getInstance(PluginManager.class);
        stage("Loading plugins");
        // Build the index on disk, avoiding a full classpath scan in CheerpJ.
        // Keep RuneLite's own dependency ordering and descriptor checks.
        List<Class<?>> builtins = new ArrayList<>();
        boolean combat = Boolean.getBoolean("fortis.combat");
        String index = combat || Boolean.getBoolean("fortis.lite") ? "/lite-plugins.txt" : "/builtin-plugins.txt";
        try (var input = OfflineDesktop.class.getResourceAsStream(index);
             var reader = new BufferedReader(new InputStreamReader(input, java.nio.charset.StandardCharsets.UTF_8))) {
            String name;
            while ((name = reader.readLine()) != null) {
                Class<?> type = Class.forName(name, false, OfflineDesktop.class.getClassLoader());
                if (type != net.runelite.client.plugins.gpu.GpuPlugin.class) builtins.add(type);
            }
        }
        if (combat) {
            builtins.add(net.runelite.client.plugins.stretchedmode.StretchedModePlugin.class);
            builtins.add(net.runelite.client.plugins.itemstats.ItemStatPlugin.class);
            builtins.add(net.runelite.client.plugins.statusbars.StatusBarsPlugin.class);
            builtins.add(net.runelite.client.plugins.boosts.BoostsPlugin.class);
            builtins.add(net.runelite.client.plugins.animsmoothing.AnimationSmoothingPlugin.class);
        }
        plugins.loadPlugins(builtins,null);
        LockedGpu.install(plugins);
        stage("Loaded "+plugins.getPlugins().size()+" plugins");
        plugins.loadDefaultPluginConfiguration(null);
        var ui=injector.getInstance(ClientUI.class);
        stage("Opening RuneLite");
        javax.swing.UIManager.put("defaultFont", new javax.swing.plaf.FontUIResource(FontManager.getRunescapeFont()));
        ui.init();
        // CheerpJ 5.1 faults in FlatButtonUI.installDefaults when RuneLite
        // builds plugin toggles, configuration buttons and spinner arrows.
        // Keep the original controls and listeners with Swing's basic UIs.
        javax.swing.UIManager.put("ButtonUI",SidebarButtonUI.class.getName());
        javax.swing.UIManager.put("ToggleButtonUI",LockedGpu.ToggleUI.class.getName());
        var overlays=injector.getInstance(OverlayManager.class);
        for (Object obj : List.of(ui,plugins,config,overlays)) bus.register(obj);
        // No account flow in this session. Leave Swing controls interactive.
        injector.getInstance(MouseManager.class).registerMouseListener(0,new net.runelite.client.input.MouseAdapter() {
            public MouseEvent mousePressed(MouseEvent e) { if (blockInput()) e.consume(); return e; }
            public MouseEvent mouseReleased(MouseEvent e) { if (blockInput()) e.consume(); return e; }
            public MouseEvent mouseClicked(MouseEvent e) { if (blockInput()) e.consume(); return e; }
        });
        injector.getInstance(KeyManager.class).registerKeyListener(new net.runelite.client.input.KeyListener() {
            public boolean isEnabledOnLoginScreen() { return true; }
            public void keyTyped(KeyEvent e) { if (blockInput()) e.consume(); }
            public void keyPressed(KeyEvent e) { if (blockInput()) e.consume(); }
            public void keyReleased(KeyEvent e) { if (blockInput()) e.consume(); }
        });
        overlays.init();
        if (world != null && world.session.probe != null) {
            // RuneLite 1.13.1 registers 71 widget positioners. Only this one
            // targets an interface in GameInterfaces' fixed layout. Filter
            // before plugins start so their own overlays remain untouched.
            overlays.removeIf(o -> o.getClass().getName().startsWith("net.runelite.client.ui.overlay.WidgetOverlays$")
                && !"MULTICOMBAT_FIXED".equals(o.getName()));
        }
        plugins.startPlugins();
        ui.show();
        var toolbar=injector.getInstance(ClientToolbar.class);
        for(var plugin:plugins.getPlugins()) {
            if (!(plugin instanceof ConfigPlugin)) continue;
            var field=ConfigPlugin.class.getDeclaredField("navButton");
            field.setAccessible(true);
            settings=(NavigationButton)field.get(plugin);
            if(settings==null) throw new IllegalStateException("Missing RuneLite configuration panel");
            SwingUtilities.invokeLater(()-> {
                toolbar.openPanel(settings);
                // X11 applies the new frame size asynchronously. Center once
                // after the initial sidebar layout, leaving later drags alone.
                var center=new javax.swing.Timer(750, e-> {
                    var frame=SwingUtilities.getWindowAncestor(settings.getPanel());
                    if(frame!=null) frame.setLocationRelativeTo(null);
                });
                center.setRepeats(false);
                center.start();
            });
        }
        if (world != null) {
            injector.getInstance(ClientThread.class).invokeLater(world::cycle);
        }
        stage("Client window ready");
        game.unblockStartup();
    }
    // Read settings only when the profiler publishes a completed sample.
    public String frameSettings() {
        var callbacks = game.getDrawCallbacks();
        String renderer = callbacks instanceof RendererProbe ? ((RendererProbe)callbacks).mode()
            : callbacks instanceof LockedGpu ? "RuneLite GPU" : "other";
        if (game.kz instanceof HudCallbacks) renderer += ((HudCallbacks)game.kz).stats();
        for (var plugin : plugins.getPlugins()) {
            if (!(plugin instanceof net.runelite.client.plugins.fps.FpsPlugin)
                || !plugins.isPluginActive(plugin)) continue;
            var fps = (net.runelite.client.plugins.fps.FpsConfig)plugins.getPluginConfigProxy(plugin);
            return renderer + " · FPS Control limits (focused / unfocused) "
                + (fps.limitFps() ? Integer.toString(fps.maxFps()) : "off") + " / "
                + (fps.limitFpsUnfocused() ? Integer.toString(fps.maxFpsUnfocused()) : "off");
        }
        return renderer + " · FPS Control inactive";
    }

    public String status() {
        if(error!=null || cache.failure!=null) return "Failed " + (error!=null?error:cache.failure);
        if (world != null && world.error != null) return "Failed " + world.error;
        var renderer=game.getDrawCallbacks();
        boolean gpu=game.isGpu() && (renderer instanceof RendererProbe ||
            renderer instanceof LockedGpu && plugins.isPluginActive((LockedGpu)renderer));
        if (world != null && world.ready && !gpu) return "Failed to initialize RuneLite GPU";
        return game.getGameState()+" cycle="+game.getGameCycle()+" cache="+cache.requests
            +" plugins="+plugins.getPlugins().size()+" smoothing="+(game.getAnimationInterpolationFilter()!=null)
            +" screen="+game.getLoginIndex()
            +" settings="+(settings!=null && settings.getPanel().isShowing())
            +" gpu="+gpu
            +(world==null ? "" : " ready="+world.ready+" root="+(world.ready ? game.getTopLevelInterfaceId() : -1)
                +" "+world.session.status()+" yaw="+game.getCameraYawTarget()+" mouse="+game.getMouseCurrentButton())
            +(FrameTiming.INSTANCE == null ? "" : " fps="+game.getFPS()+" timing="+FrameTiming.INSTANCE.report);
    }
}
