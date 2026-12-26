import net.runelite.client.config.FontType;
import net.runelite.client.config.Keybind;
import net.runelite.client.config.RuneLiteConfig;
import net.runelite.client.eventbus.EventBus;
import net.runelite.client.eventbus.Subscribe;
import net.runelite.client.events.ConfigChanged;
import net.runelite.client.events.ProfileChanged;
import net.runelite.client.ui.overlay.OverlayRenderer;

/** The pinned OverlayRenderer reads these three settings for each nonempty
 * layer. Keep the original configuration proxy for plugins and hotkeys. */
public final class OverlayFonts implements RuneLiteConfig {
    private final RuneLiteConfig source;
    private volatile boolean dirty=true;
    private FontType dynamic, tooltip, ui;

    OverlayFonts(RuneLiteConfig source) { this.source=source; }

    static void install(OverlayRenderer renderer, EventBus bus) {
        try {
            var field=OverlayRenderer.class.getDeclaredField("runeLiteConfig");
            field.setAccessible(true);
            RuneLiteConfig original=(RuneLiteConfig)field.get(renderer);
            if (original==null || original instanceof OverlayFonts) return;
            OverlayFonts fonts=new OverlayFonts(original);
            bus.register(fonts);
            field.set(renderer,fonts);
        } catch (ReflectiveOperationException | RuntimeException e) {
            System.err.println("[desktop] Using RuneLite overlay font lookup: "+e);
        }
    }

    @Subscribe
    public void onConfigChanged(ConfigChanged event) {
        if (GROUP_NAME.equals(event.getGroup())) dirty=true;
    }

    @Subscribe
    public void onProfileChanged(ProfileChanged event) { dirty=true; }

    private void refresh() {
        if (!dirty) return;
        dirty=false;
        dynamic=source.dynamicOverlayFont();
        tooltip=source.tooltipFont();
        ui=source.interfaceFont();
    }

    @Override public FontType dynamicOverlayFont() { refresh(); return dynamic; }
    @Override public FontType tooltipFont() { refresh(); return tooltip; }
    @Override public FontType interfaceFont() { refresh(); return ui; }
    @Override public Keybind dragHotkey() { return source.dragHotkey(); }
}
