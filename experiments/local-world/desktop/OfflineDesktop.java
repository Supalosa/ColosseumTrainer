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
    public String command() { return world.session.command(); }

    private boolean blockInput() {
        return world == null || !world.ready || world.error != null
            || game.getGameState() != GameState.LOGGED_IN;
    }

    public void start(int pageSize, String seed) throws Exception {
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
        CacheSeed.install(seed);
        stage("Starting client thread");
        game.initialize();
        cache=new CacheSocket("/str",pageSize);
        vy.rx(au.pm,cache,false,-1901362999);
        var config=injector.getInstance(ConfigManager.class);
        config.load();
        var bus=injector.getInstance(EventBus.class);
        plugins=injector.getInstance(PluginManager.class);
        stage("Loading plugins");
        // Only bundled plugins that can be used without a RuneLite account,
        // plugin hub, world list, or hiscores. Use the stock Guice modules.
        plugins.loadPlugins(List.of(
            ConfigPlugin.class,
            net.runelite.client.plugins.antidrag.AntiDragPlugin.class,
            net.runelite.client.plugins.camera.CameraPlugin.class,
            net.runelite.client.plugins.entityhider.EntityHiderPlugin.class,
            net.runelite.client.plugins.fps.FpsPlugin.class,
            net.runelite.client.plugins.groundmarkers.GroundMarkerPlugin.class,
            net.runelite.client.plugins.inventorygrid.InventoryGridPlugin.class,
            net.runelite.client.plugins.inventorytags.InventoryTagsPlugin.class,
            net.runelite.client.plugins.keyremapping.KeyRemappingPlugin.class,
            net.runelite.client.plugins.minimap.MinimapPlugin.class,
            net.runelite.client.plugins.mousehighlight.MouseHighlightPlugin.class,
            net.runelite.client.plugins.notes.NotesPlugin.class,
            net.runelite.client.plugins.npchighlight.NpcIndicatorsPlugin.class,
            net.runelite.client.plugins.prayer.PrayerPlugin.class,
            net.runelite.client.plugins.skillcalculator.SkillCalculatorPlugin.class,
            net.runelite.client.plugins.tileindicators.TileIndicatorsPlugin.class
        ),null);
        LockedGpu.install(plugins);
        plugins.loadDefaultPluginConfiguration(null);
        var ui=injector.getInstance(ClientUI.class);
        stage("Opening RuneLite");
        // Use the actual font object. Looking it up again by family through
        // StyleContext in CheerpJ substitutes a system font for RuneScape.
        try (var input = net.runelite.client.ui.FontManager.class.getResourceAsStream("runescape.ttf")) {
            var font = Font.createFont(Font.TRUETYPE_FONT, input).deriveFont(16f);
            javax.swing.UIManager.put("defaultFont", new javax.swing.plaf.FontUIResource(font));
        }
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
    public String status() {
        if(error!=null || cache.failure!=null) return "Failed " + (error!=null?error:cache.failure);
        if (world != null && world.error != null) return "Failed " + world.error;
        var renderer=game.getDrawCallbacks();
        boolean gpu=game.isGpu() && renderer instanceof LockedGpu && plugins.isPluginActive((LockedGpu)renderer);
        if (world != null && world.ready && !gpu) return "Failed to initialize RuneLite GPU";
        return game.getGameState()+" cycle="+game.getGameCycle()+" cache="+cache.requests
            +" plugins="+plugins.getPlugins().size()+" screen="+game.getLoginIndex()
            +" settings="+(settings!=null && settings.getPanel().isShowing())
            +" gpu="+gpu
            +(world==null ? "" : " ready="+world.ready+" root="+(world.ready ? game.getTopLevelInterfaceId() : -1)
                +" "+world.session.status());
    }
}
