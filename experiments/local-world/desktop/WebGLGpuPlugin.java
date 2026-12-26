import javax.swing.SwingUtilities;
import net.runelite.client.plugins.Plugin;
import net.runelite.client.plugins.PluginDescriptor;
import net.runelite.client.plugins.PluginInstantiationException;
import net.runelite.client.plugins.PluginManager;

/** Selects WebGL frame rendering while the shared GPU context stays alive. */
@PluginDescriptor(name="GPU (WebGL)", configName="webglgpuplugin", enabledByDefault=false,
    description="Render terrain, actors, transparency and the interface with WebGL2. Both renderers use GPU settings.",
    tags={"renderer", "graphics", "terrain", "native"})
public final class WebGLGpuPlugin extends Plugin {
    private static native void selected(int enabled);
    private static native int request();
    volatile boolean enabled;

    @Override protected void startUp() {
        enabled=true;
        selected(1);
    }

    @Override protected void shutDown() {
        enabled=false;
        selected(0);
    }

    // Header changes go through RuneLite so the sidebar, config and renderer
    // all observe the same plugin lifecycle. Poll on the status thread only.
    void poll(PluginManager plugins) {
        int next=request();
        if (next<0) return;
        SwingUtilities.invokeLater(() -> {
            boolean on=next!=0;
            try {
                plugins.setPluginEnabled(this,on);
                if (on) plugins.startPlugin(this);
                else plugins.stopPlugin(this);
            } catch (PluginInstantiationException e) {
                e.printStackTrace();
            }
            selected(enabled ? 1 : 0);
        });
    }
}
