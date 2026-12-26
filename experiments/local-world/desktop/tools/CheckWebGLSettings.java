import net.runelite.client.eventbus.EventBus;
import net.runelite.client.events.ConfigChanged;
import net.runelite.client.events.ProfileChanged;
import net.runelite.client.plugins.gpu.GpuPluginConfig;
import net.runelite.client.plugins.gpu.config.UIScalingMode;

final class CheckWebGLSettings {
    private static final class Source implements GpuPluginConfig {
        int reads,distance=70;
        boolean smooth=true;
        UIScalingMode scaling=UIScalingMode.LINEAR;
        public int drawDistance() { reads++; return distance; }
        public boolean smoothBanding() { return smooth; }
        public UIScalingMode uiScalingMode() { return scaling; }
    }
    public static void main(String[] args) {
        Source source=new Source();
        WebGLSettings settings=new WebGLSettings(source);
        EventBus bus=new EventBus();
        bus.register(settings);
        settings.refresh();
        if (settings.distance!=70 || settings.banding!=0 || settings.linear!=1)
            throw new AssertionError("Initial GPU values");
        ConfigChanged e=new ConfigChanged();
        e.setGroup("other");
        bus.post(e);
        for (int i=0;i<120;i++) settings.refresh();
        if (source.reads!=1) throw new AssertionError("Repeated configuration lookup");
        source.distance=200;
        source.smooth=false;
        source.scaling=UIScalingMode.NEAREST;
        e.setGroup("gpu");
        bus.post(e);
        if (settings.distance!=70) throw new AssertionError("Settings changed mid-frame");
        settings.refresh();
        if (source.reads!=2 || settings.distance!=184 || settings.banding!=1 || settings.linear!=0)
            throw new AssertionError("GPU update");
        source.distance=-1;
        bus.post(new ProfileChanged());
        settings.refresh();
        if (settings.distance!=0 || source.reads!=3) throw new AssertionError("Profile update");
        System.out.println("GPU settings reused, refreshed on config and profile changes");
    }
}
