package lab;

import java.time.temporal.ChronoUnit;
import javax.swing.SwingUtilities;
import net.runelite.api.events.GameTick;
import net.runelite.client.eventbus.EventBus;
import net.runelite.client.eventbus.Subscribe;
import net.runelite.client.plugins.Plugin;
import net.runelite.client.plugins.PluginDescriptor;
import net.runelite.client.plugins.PluginInstantiationException;
import net.runelite.client.task.Schedule;

public final class LifecycleCheck {
    @PluginDescriptor(name="Test plugin")
    public static final class TestPlugin extends Plugin {
        int starts, stops, ticks;
        boolean fail;

        protected void startUp() {
            starts++;
            if (fail) throw new IllegalStateException("Deliberate startup failure");
        }
        protected void shutDown() { stops++; }
        @Subscribe public void onGameTick(GameTick event) { ticks++; }
        @Schedule(period=1,unit=ChronoUnit.SECONDS) public void task() {}
    }

    private static void check() throws Exception {
        EventBus bus = new EventBus();
        PluginHost host = new PluginHost(null, bus);
        TestPlugin plugin = new TestPlugin();
        host.manager.add(plugin);
        for (int n = 1; n <= 2; n++) {
            host.setActive(plugin, true);
            host.setActive(plugin, true);
            bus.post(new GameTick());
            require(plugin.starts == n && plugin.ticks == n && host.scheduled() == 1);
            host.setActive(plugin, false);
            host.setActive(plugin, false);
            bus.post(new GameTick());
            require(plugin.stops == n && plugin.ticks == n && host.scheduled() == 0);
        }
        plugin.fail = true;
        try {
            host.setActive(plugin, true);
            throw new AssertionError("Failed start was accepted");
        } catch (PluginInstantiationException expected) {
            require(!host.manager.isPluginEnabled(plugin) && !host.manager.isPluginActive(plugin));
            require(plugin.stops == 3);
        }
        plugin.fail = false;
        host.setActive(plugin, true);
        host.close();
        bus.post(new GameTick());
        require(host.manager.getPlugins().isEmpty() && plugin.ticks == 2 && plugin.stops == 4);
        System.out.println("Lifecycle, event delivery, scheduling, rollback and unload passed");
    }

    private static void require(boolean ok) {
        if (!ok) throw new AssertionError();
    }

    public static void main(String[] args) throws Exception {
        SwingUtilities.invokeAndWait(() -> {
            try { check(); } catch (Exception e) { throw new RuntimeException(e); }
        });
    }
}
