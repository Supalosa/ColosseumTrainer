import net.runelite.client.eventbus.Subscribe;
import net.runelite.client.events.ConfigChanged;
import net.runelite.client.events.ProfileChanged;
import net.runelite.client.plugins.gpu.GpuPluginConfig;
import net.runelite.client.plugins.gpu.config.AntiAliasingMode;
import net.runelite.client.plugins.gpu.config.UIScalingMode;

/** Read RuneLite's configuration proxy on the client thread. Changes may
 * arrive on the EDT, so invalidate without modifying a pass in progress. */
public final class WebGLSettings {
    private final GpuPluginConfig source;
    private volatile boolean dirty=true;
    int threads,filter,distance,fog,banding,light,mode,intensity,linear;
    AntiAliasingMode aa;

    WebGLSettings(GpuPluginConfig source) { this.source=source; }

    @Subscribe
    public void onConfigChanged(ConfigChanged change) {
        if (GpuPluginConfig.GROUP.equals(change.getGroup())) dirty=true;
    }

    @Subscribe
    public void onProfileChanged(ProfileChanged change) { dirty=true; }

    void refresh() {
        if (!dirty) return;
        // Clear before reading so a concurrent update schedules another read.
        dirty=false;
        threads=source.numThreads();
        aa=source.antiAliasingMode();
        filter=source.anisotropicFilteringLevel();
        distance=Math.max(0,Math.min(184,source.drawDistance()));
        fog=source.fogDepth();
        banding=source.smoothBanding()?0:1;
        light=source.brightTextures()?1:0;
        mode=source.colorBlindMode().ordinal();
        intensity=source.colorBlindIntensity();
        UIScalingMode scale=source.uiScalingMode();
        linear=scale==UIScalingMode.LINEAR || scale==UIScalingMode.HYBRID ? 1 : 0;
    }
}
