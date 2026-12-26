import net.runelite.client.config.FontType;
import net.runelite.client.config.Keybind;
import net.runelite.client.config.RuneLiteConfig;
import net.runelite.client.eventbus.EventBus;
import net.runelite.client.events.ConfigChanged;
import net.runelite.client.events.ProfileChanged;

final class CheckOverlayFonts {
    static final class Source implements RuneLiteConfig {
        int reads,keys;
        FontType dynamic=FontType.REGULAR;
        public FontType dynamicOverlayFont() { reads++; return dynamic; }
        public FontType tooltipFont() { reads++; return FontType.SMALL; }
        public FontType interfaceFont() { reads++; return FontType.BOLD; }
        public Keybind dragHotkey() { keys++; return Keybind.NOT_SET; }
    }

    public static void main(String[] args) {
        Source source=new Source();
        OverlayFonts fonts=new OverlayFonts(source);
        EventBus bus=new EventBus();
        bus.register(fonts);
        ConfigChanged event=new ConfigChanged();
        event.setGroup("other");
        for (int i=0;i<120;i++) {
            bus.post(event);
            if (fonts.tooltipFont()!=FontType.SMALL || fonts.interfaceFont()!=FontType.BOLD ||
                fonts.dynamicOverlayFont()!=FontType.REGULAR || fonts.dragHotkey()!=Keybind.NOT_SET)
                throw new AssertionError("Unexpected overlay settings");
        }
        if (source.reads!=3 || source.keys!=120) throw new AssertionError("Unexpected lookup count");
        source.dynamic=FontType.BOLD;
        event.setGroup(RuneLiteConfig.GROUP_NAME);
        bus.post(event);
        if (fonts.dynamicOverlayFont()!=FontType.BOLD || source.reads!=6)
            throw new AssertionError("Config change");
        source.dynamic=FontType.SMALL;
        bus.post(new ProfileChanged());
        if (fonts.dynamicOverlayFont()!=FontType.SMALL || source.reads!=9)
            throw new AssertionError("Profile change");
        System.out.println("Overlay fonts refreshed and drag hotkey live");
    }
}
