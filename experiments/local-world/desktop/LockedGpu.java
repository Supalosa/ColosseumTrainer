import java.awt.event.HierarchyEvent;
import java.awt.event.HierarchyListener;
import javax.swing.AbstractButton;
import javax.swing.JComponent;
import javax.swing.JLabel;
import javax.swing.plaf.ComponentUI;
import javax.swing.plaf.basic.BasicToggleButtonUI;
import net.runelite.client.RuneLite;
import net.runelite.client.config.ConfigManager;
import net.runelite.client.eventbus.Subscribe;
import net.runelite.client.events.ProfileChanged;
import net.runelite.client.plugins.PluginDescriptor;
import net.runelite.client.plugins.PluginManager;
import net.runelite.client.plugins.gpu.GpuPlugin;

/** The desktop tab owns one CheerpJ X11 connection and one GL context. */
@PluginDescriptor(name="GPU", configName="gpuplugin", tags={"fog", "draw distance"},
    description="GPU rendering stays on for this browser session")
public final class LockedGpu extends GpuPlugin {
    private boolean started;

    static void install(PluginManager plugins) {
        // RuneLite's class scanner accepts only direct subclasses of Plugin.
        // Use the same child bindings as PluginModule for this GPU subclass.
        var gpu = new LockedGpu();
        gpu.injector = RuneLite.getInjector().createChildInjector(binder -> {
            binder.bind(LockedGpu.class).toInstance(gpu);
            binder.install(gpu);
        });
        plugins.add(gpu);
        plugins.setPluginEnabled(gpu, true);
        var config = gpu.injector.getInstance(ConfigManager.class);
        // Keep uploads on the client thread and load only the local scene.
        config.setConfiguration("gpu", "numThreads", 0);
        config.setConfiguration("gpu", "expandedMapLoadingChunks", 0);
    }

    @Subscribe(priority=1)
    public void onProfileChanged(ProfileChanged event) {
        injector.getInstance(PluginManager.class).setPluginEnabled(this, true);
    }

    @Override protected void startUp() {
        if (started) return;
        super.startUp();
        started = true;
    }

    @Override protected void shutDown() {
        // AWTContext.destroy closes CheerpJ's shared X11 connection. Let the
        // browser release the context when the tab goes away instead.
    }

    /** Lock the on/off button in both the plugin list and its settings page. */
    public static final class ToggleUI extends BasicToggleButtonUI implements HierarchyListener {
        public static ComponentUI createUI(JComponent component) {
            return new ToggleUI();
        }

        @Override protected void installListeners(AbstractButton button) {
            super.installListeners(button);
            SidebarButtonUI.styleIcon(button);
            if (button.getClass().getName().equals("net.runelite.client.plugins.config.PluginToggleButton"))
                button.addHierarchyListener(this);
        }

        @Override protected void uninstallListeners(AbstractButton button) {
            button.removeHierarchyListener(this);
            super.uninstallListeners(button);
        }

        @Override public void hierarchyChanged(HierarchyEvent event) {
            var button = (AbstractButton) event.getComponent();
            if ((event.getChangeFlags() & HierarchyEvent.SHOWING_CHANGED) == 0 || !button.isShowing()) return;
            // The title is a sibling of the switch on the settings page,
            // and a sibling of its button group in the list.
            var parent = button.getParent();
            for (int i = 0; i < 2 && parent != null; i++, parent = parent.getParent()) {
                for (var component : parent.getComponents()) {
                    if (component instanceof JLabel && "GPU".equals(((JLabel) component).getText())) {
                        button.setDisabledSelectedIcon(button.getSelectedIcon());
                        button.setEnabled(false);
                        button.setToolTipText("GPU stays on in this browser session");
                        return;
                    }
                }
            }
        }
    }
}
