package lab;

import java.lang.reflect.Method;
import net.runelite.client.plugins.PluginDescriptor;
import net.runelite.api.Client;
import net.runelite.client.callback.ClientThread;
import net.runelite.client.callback.RenderCallbackManager;
import net.runelite.client.plugins.gpu.GpuPlugin;
import net.runelite.client.plugins.gpu.GpuPluginConfig;
import net.runelite.client.ui.DrawManager;

final class GpuSession {
    private final boolean forced = "force".equals(System.getProperty("lab.gpu"));
    private final Client client;
    private final PluginHost host;
    // rlawt destroy closes CheerpJ's shared X11 connection. Own a single GL
    // context for the page lifetime, parking callbacks when disabled.
    @PluginDescriptor(name="GPU", enabledByDefault=false, description="Render the scene with RuneLite GPU")
    private static final class ReusableGpu extends GpuPlugin {
        volatile boolean initialized;
        @Override protected void startUp() { if (!initialized) super.startUp(); }
        @Override protected void shutDown() {}
    }
    private final ReusableGpu gpu = new ReusableGpu();
    private final ClientThread thread = new ClientThread();
    private final Method drain = ClientThread.class.getDeclaredMethod("invoke");
    private void bind(String name, Object value) throws ReflectiveOperationException {
        var field = GpuPlugin.class.getDeclaredField(name);
        field.setAccessible(true);
        field.set(gpu,value);
    }

    GpuSession(Client client, PluginHost host, DrawManager draws, net.runelite.client.ui.ContainableFrame frame) throws Exception {
        this.client = client;
        this.host = host;
        drain.setAccessible(true);
        PluginHost.inject(thread, "client", client);
        GpuPluginConfig config = new GpuPluginConfig() {
            public int numThreads() { return 0; }
            public int expandedMapLoadingZones() { return 0; }
        };
        var ui = PluginHost.create(net.runelite.client.ui.ClientUI.class,
            new net.runelite.client.config.RuneLiteConfig(){}, null, client, host.config,
            (javax.inject.Provider<ClientThread>)() -> thread, host.bus, false, "Colosseum");
        PluginHost.inject(ui, "frame", frame);
        bind("clientUI", ui);
        bind("client", client);
        bind("config", config);
        bind("clientThread", thread);
        bind("pluginManager", host.manager);
        bind("drawManager", draws);
        bind("renderCallbackManager", new RenderCallbackManager());
        bind("textureManager", PluginHost.create(Class.forName("net.runelite.client.plugins.gpu.TextureManager")));
        bind("regionManager", PluginHost.create(Class.forName("net.runelite.client.plugins.gpu.RegionManager"), config));
    }

    void install(Sidebar sidebar) throws Exception {
        var toggle = host.install(sidebar, gpu, forced || "1".equals(System.getProperty("lab.gpu")));
        if (forced) {
            toggle.setEnabled(false);
            toggle.setToolTipText("GPU locked by ?gpu=force");
        }
    }

    void pump() throws Exception {
        drain.invoke(thread);
        boolean active = host.manager.isPluginActive(gpu);
        if (forced && (!active || !client.isGpu() || client.getDrawCallbacks() != gpu))
            throw new IllegalStateException("GPU unavailable. Remove ?gpu=force to start in software mode.");
        if (client.getDrawCallbacks() == gpu && client.isGpu()) {
            gpu.initialized = true;
            if (!active) {
                client.setGpuFlags(0);
                client.setDrawCallbacks(null);
                client.setUnlockedFps(false);
                client.setExpandedMapLoading(0);
                client.resizeCanvas();
            }
        } else if (active && gpu.initialized) {
            var setup = GpuPlugin.class.getDeclaredMethod("setupGpuFlags");
            setup.setAccessible(true);
            setup.invoke(gpu);
            client.setDrawCallbacks(gpu);
            client.resizeCanvas();
        }
    }
}
