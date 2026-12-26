import com.google.inject.Guice;
import net.runelite.api.ClientConfiguration;
import net.runelite.api.GameState;
import net.runelite.client.callback.ClientThread;
import net.runelite.client.*;
import net.runelite.client.externalplugins.ExternalPluginManager;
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
import java.io.*;
import java.net.*;
import java.util.*;

public final class OfflineDesktop implements ClientConfiguration {
    private static native int setupLayout();
    private static native void preloaded();
    private static native void progress(int phase);
    private static native boolean hasImport();
    private static native boolean groupXp();
    private final client game = new client();
    private CacheSocket cache;
    private LocalWorld world;
    private volatile String error;
    private PluginManager plugins;
    private WebGLGpuPlugin webgl;
    private NavigationButton settings;
    private final URL base = new URL("http://127.0.0.1/");
    private final Map<String,String> params = Map.of("3","true","4","1","5","1","7","0","10","5","12","301","14","0","15","0","17",OfflineWorldList.URL_SPEC,"25","243.1");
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
    public void openKeybinds() { world.session.requestKeybinds(); }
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
        var http = PluginHub.httpClient();
        var loader = new RuntimeConfigLoader(http) {
            final RuntimeConfig config = new RuntimeConfig();
            public RuntimeConfig get() { return config; }
            public RuntimeConfig tryGet() { return config; }
        };
        var injector = Guice.createInjector(new RuneLiteModule(http,()->game,loader,false,false,true,
            RuneLite.DEFAULT_SESSION_FILE,null,null,false,true));
        RuneLite.setInjector(injector);
        injector.injectMembers(game);
        if (FrameTiming.INSTANCE != null || SceneOverlayTiming.CACHE || Boolean.getBoolean("fortis.webglAvailable"))
            game.uf = new TimedCallbacks(game, FrameTiming.INSTANCE, injector);
        if (seed != null) CacheSeed.install(seed);
        stage("Starting client thread");
        game.initialize();
        cache=new CacheSocket(cacheRoot,pageSize);
        // The local pack uses the client's 16-bit JS5 group format.
        aae.pd = WasmFiles.ENABLED ? new LocalArchives() : new vu(0);
        vu.xi(aae.pd,cache,false,652803837);
        var config=injector.getInstance(ConfigManager.class);
        config.load();
        boolean browser = Boolean.getBoolean("fortis.browser");
        var bus=injector.getInstance(EventBus.class);
        plugins=injector.getInstance(PluginManager.class);
        stage("Loading plugins");
        if (browser) progress(0);
        boolean gpuOnly = Boolean.getBoolean("fortis.gpuOnly");
        if (!gpuOnly) {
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
            if (Boolean.getBoolean("fortis.webglAvailable")) builtins.add(WebGLGpuPlugin.class);
            plugins.loadPlugins(builtins,null);
            for (var plugin : plugins.getPlugins()) {
                if (plugin instanceof WebGLGpuPlugin) {
                    webgl=(WebGLGpuPlugin)plugin;
                    plugins.setPluginEnabled(webgl,Boolean.getBoolean("fortis.webglZones"));
                }
            }
        }
        LockedGpu.install(plugins,webgl);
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
        // No account flow in this session. Leave Swing controls interactive.
        injector.getInstance(MouseManager.class).registerMouseListener(0,new net.runelite.client.input.MouseAdapter() {
            public MouseEvent mousePressed(MouseEvent e) { if (blockInput()) e.consume(); return e; }
            public MouseEvent mouseReleased(MouseEvent e) { if (blockInput()) e.consume(); return e; }
            public MouseEvent mouseClicked(MouseEvent e) { if (blockInput()) e.consume(); return e; }
        });
        injector.getInstance(KeyManager.class).registerKeyListener(new net.runelite.client.input.KeyListener() {
            public boolean isEnabledOnLoginScreen() { return true; }
            public void keyTyped(KeyEvent e) { if (blockInput()) e.consume(); else world.session.remap(e); }
            public void keyPressed(KeyEvent e) { if (blockInput()) e.consume(); else world.session.remap(e); }
            public void keyReleased(KeyEvent e) { if (blockInput()) e.consume(); else world.session.remap(e); }
        });
        overlays.init();
        if (browser && world != null)
            filterWidgetOverlays(overlays);
        if (browser) game.unblockStartup();
        // Active full-plugin callbacks can stall the WasmGC map loader.
        // Start them once the player and interface are available.
        boolean fullWasm = WasmFiles.ENABLED && world != null && !gpuOnly
            && !Boolean.getBoolean("fortis.lite") && !Boolean.getBoolean("fortis.combat");
        boolean preparingScene = fullWasm || (browser && world != null && setupLayout() == 0);
        if (preparingScene) {
            // GPU is mandatory for every layout. Defer the initial player
            // update, HUD and optional plugins until settings are available.
            progress(1);
            startRenderer(fullWasm);
            ui.show();
            world.awaitingSetup = true;
            injector.getInstance(ClientThread.class).invokeLater(world::cycle);
        }
        if (browser && world != null) {
            int root;
            boolean notified = false;
            while ((root = setupLayout()) == 0 || (fullWasm && !world.sceneLoaded)) {
                if (world.error != null) throw new IllegalStateException(world.error);
                if (cache.failure != null) throw new IOException(cache.failure);
                if (error != null) throw new IllegalStateException(error);
                if (!notified && root == 0 && world.sceneLoaded) {
                    preloaded();
                    notified = true;
                }
                Thread.sleep(100);
            }
            world.session.initialLayout(root);
            world.session.groupXp = groupXp();
        }
        if (browser && hasImport()) {
            // The browser stages only the selected settings for this boot.
            try (var reader = java.nio.file.Files.newBufferedReader(java.nio.file.Path.of("/str/settings.json"))) {
                String[][] entries = new com.google.gson.Gson().fromJson(reader, String[][].class);
                for (String[] entry : entries) config.setConfiguration(entry[0],entry[1],entry[2]);
                config.sendConfig();
            }
        }
        // Lite's optional Stretched Mode depends on the chosen profile.
        if (!gpuOnly && Boolean.getBoolean("fortis.lite") && !Boolean.getBoolean("fortis.combat")
                && "true".equals(config.getConfiguration("runelite","stretchedmodeplugin"))) {
            plugins.loadPlugins(List.of(net.runelite.client.plugins.stretchedmode.StretchedModePlugin.class),null);
            plugins.loadDefaultPluginConfiguration(null);
        }
        if (!gpuOnly) bus.register(new WarbandSwaps(game,config));
        for (Object obj : List.of(ui,plugins,config,overlays)) bus.register(obj);
        stage("Loaded "+plugins.getPlugins().size()+" plugins");
        if (browser) progress(2);
        if (!fullWasm) plugins.startPlugins();
        if (!preparingScene) ui.show();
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
        if (fullWasm) {
            world.startingPlugins = true;
            world.awaitingSetup = false;
            while (!world.ready) {
                if (world.error != null) throw new IllegalStateException(world.error);
                Thread.sleep(50);
            }
            startPluginBatch();
            world.startingPlugins = false;
        }
        else if (preparingScene) {
            world.awaitingSetup = false;
        } else if (world != null) {
            injector.getInstance(ClientThread.class).invokeLater(world::cycle);
        }
        if (browser) progress(3);
        stage("Client window ready");
        if (!browser) game.unblockStartup();
        // Without RuneLite's startup splash the manager starts plugins immediately.
        // Restore them asynchronously once the UI and bundled services are ready.
        if (gpuOnly) return;
        var external = injector.getInstance(ExternalPluginManager.class);
        bus.register(external);
        external.update();
    }
    private void startRenderer(boolean sidebar) throws Exception {
        for (var plugin : plugins.getPlugins()) {
            if (plugin instanceof LockedGpu || plugin == webgl || (sidebar && plugin instanceof ConfigPlugin)) {
                SwingUtilities.invokeAndWait(() -> {
                    try { plugins.startPlugin(plugin); }
                    catch (Exception e) { throw new IllegalStateException(e); }
                });
            }
        }
    }

    // Only remove stock positioners for interface groups the arena never
    // loads. Keep plugin overlays and specialized subclasses such as XP.
    private static void filterWidgetOverlays(OverlayManager overlays) {
        try {
            Class<?> type = Class.forName("net.runelite.client.ui.overlay.WidgetOverlays$WidgetOverlay");
            var id = type.getDeclaredField("componentId");
            id.setAccessible(true);
            overlays.removeIf(overlay -> {
                if (overlay.getClass() != type) return false;
                try {
                    return !GameInterfaces.available(id.getInt(overlay) >>> 16);
                } catch (IllegalAccessException ignored) {
                    return false;
                }
            });
        } catch (ReflectiveOperationException | RuntimeException ex) {
            System.err.println("[desktop] Could not filter widget overlays: " + ex);
        }
    }

    // Read settings only when the profiler publishes a completed sample.
    public String frameSettings() {
        var callbacks = game.getDrawCallbacks();
        String renderer = callbacks instanceof LockedGpu ? "RuneLite GPU" : "other";
        if (FrameTiming.INSTANCE != null) renderer += FrameTiming.INSTANCE.detail;
        var gpu = RuneLite.getInjector().getInstance(ConfigManager.class)
            .getConfig(net.runelite.client.plugins.gpu.GpuPluginConfig.class);
        renderer += " · GPU config: unlock " + gpu.unlockFps() + ", target " + gpu.fpsTarget()
            + ", sync " + gpu.syncMode() + ", AA " + gpu.antiAliasingMode() + ", distance " + gpu.drawDistance();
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

    // RuneLite 1.13.10 makes one Swing round trip per plugin. With the
    // scene rendering under WasmGC, each can wait for a full frame.
    // Keep manager ordering, enablement, error handling and injector cleanup.
    private void startPluginBatch() throws Exception {
        var ordered = new ArrayList<>(plugins.getPlugins());
        SwingUtilities.invokeAndWait(() -> {
            for (var plugin : ordered) {
                try { plugins.startPlugin(plugin); }
                catch (net.runelite.client.plugins.PluginInstantiationException e) {
                    System.err.println("Unable to start plugin " + plugin.getClass().getSimpleName());
                    e.printStackTrace();
                }
            }
        });
        for (var plugin : ordered)
            net.runelite.client.util.ReflectUtil.queueInjectorAnnotationCacheInvalidation(plugin.getInjector());
    }

    public String status() {
        if (webgl!=null) webgl.poll(plugins);
        if(error!=null || cache.failure!=null) return "Failed " + (error!=null?error:cache.failure);
        if (world != null && world.error != null) return "Failed " + world.error;
        var renderer=game.getDrawCallbacks();
        boolean gpu=game.isGpu() && renderer instanceof LockedGpu && plugins.isPluginActive((LockedGpu)renderer);
        if (world != null && world.ready && !gpu) return "Failed to initialize RuneLite GPU";
        return game.getGameState()+" cycle="+game.getGameCycle()+" cache="+cache.requests
            +" plugins="+plugins.getPlugins().size()+" smoothing="+(game.getAnimationInterpolationFilter()!=null)
            +" screen="+game.getLoginIndex()
            +" settings="+(settings!=null && settings.getPanel().isShowing())
            +" gpu="+gpu
            +(world==null ? "" : " ready="+world.ready+" root="+(world.ready ? game.getTopLevelInterfaceId() : -1)
                +" "+world.session.status()+" yaw="+game.getCameraYawTarget()+" mouse="+game.getMouseCurrentButton())
            +" rendered="+(gpu && ((LockedGpu)renderer).rendered)
            +(FrameTiming.INSTANCE == null ? "" : " fps="+game.getFPS()+" timing="+FrameTiming.INSTANCE.report);
    }
}
