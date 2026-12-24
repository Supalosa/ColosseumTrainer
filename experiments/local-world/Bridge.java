package lab;

import java.lang.reflect.Field;
import javax.swing.*;
import net.runelite.api.Client;
import net.runelite.api.Player;
import net.runelite.api.Skill;
import net.runelite.api.coords.LocalPoint;
import net.runelite.api.events.GameTick;
import net.runelite.client.eventbus.EventBus;
import net.runelite.client.plugins.Plugin;
import net.runelite.client.plugins.PluginDescriptor;

public final class Bridge {
    @PluginDescriptor(name="Tile indicators") public static class Tiles extends Plugin {}
    @PluginDescriptor(name="Health bar") public static class Health extends Plugin {}
    @PluginDescriptor(name="Coordinates") public static class Coords extends Plugin {}
    @PluginDescriptor(name="Player shadow") public static class Shadow extends Plugin {}
    @PluginDescriptor(name="Follow player") public static class Follow extends Plugin {}

    private final EventBus bus = new EventBus();
    private final Client client;
    private final Field east, north;
    private int observed, health;
    private LocalPoint position;
    private Sidebar sidebar;
    private final Tiles tiles = new Tiles();
    private final Health bar = new Health();
    private final Coords coords = new Coords();
    private final Shadow shadow = new Shadow();
    private final Follow follow = new Follow();
    private PluginHost host;

    // Version-specific bootstrap for the local 1.13.1 injected client.
    private static Field field(String owner, String name) throws Exception {
        Field f = Class.forName(owner).getDeclaredField(name);
        f.setAccessible(true);
        return f;
    }

    public Bridge() throws Exception {
        client = (Client) Class.forName("client").getConstructor().newInstance();
        field("fz", "cw").set(null, client);
        east = field("ci", "bd");
        north = field("ci", "bw");
        bus.register(GameTick.class, event -> {
            observed = client.getTickCount();
            health = client.getBoostedSkillLevel(Skill.HITPOINTS);
            position = client.getLocalPlayer().getLocalLocation();
        }, 0);
    }

    public Client client() { return client; }
    public boolean showCoordinates() { return host.manager.isPluginActive(coords); }
    public boolean showTiles() { return host.manager.isPluginActive(tiles); }
    public boolean showHealth() { return host.manager.isPluginActive(bar); }
    public boolean showShadow() { return host.manager.isPluginActive(shadow); }
    public boolean followPlayer() { return host.manager.isPluginActive(follow); }

    private GpuSession gpu;
    public JPanel pluginPanel(net.runelite.client.ui.ContainableFrame frame) throws Exception {
        host = new PluginHost(client, bus);
        sidebar = new Sidebar(host);
        var setup = new java.util.concurrent.FutureTask<Void>(() -> {
            host.install(sidebar, tiles, true);
            host.install(sidebar, bar, true);
            host.install(sidebar, coords, false);
            host.install(sidebar, shadow, true);
            host.install(sidebar, follow, true);
            if (frame != null) {
                host.installFps(sidebar);
                gpu = new GpuSession(client,host,host.draws,frame);
                gpu.install(sidebar);
            }
            return null;
        });
        if (SwingUtilities.isEventDispatchThread()) setup.run();
        else SwingUtilities.invokeAndWait(setup);
        setup.get();
        return sidebar;
    }

    public void close() throws Exception {
        if (SwingUtilities.isEventDispatchThread()) host.close();
        else SwingUtilities.invokeAndWait(host::close);
    }

    private final java.util.Queue<Object> deferred = new java.util.concurrent.ConcurrentLinkedQueue<>();
    public void post(Object event) { bus.post(event); }
    public void defer(Object event) { deferred.add(event); }

    public void serverTick(int tick) {
        Object event;
        while ((event = deferred.poll()) != null) bus.post(event);
        client.setTickCount(tick);
        bus.post(new GameTick());
        host.tick();
        int hp = health;
        SwingUtilities.invokeLater(() -> sidebar.updateStats(tick, hp));
    }

    public void clientTick() { bus.post(new net.runelite.api.events.ClientTick()); }
    public void beforeRender() { host.beforeRender(); }
    public void draw(java.awt.Graphics2D g, java.awt.Image frame) { host.draw(g,frame,client.isGpu()); }
    public void pumpGpu() throws Exception { gpu.pump(); }
    public String pluginStatus() { return host.status(); }

    public void open(int height) throws Exception {
        var ctor = Class.forName("bd").getDeclaredConstructor(int.class);
        ctor.setAccessible(true);
        field("cd", "rz").set(null, ctor.newInstance(0));
        pluginPanel(null);
        JFrame window = new JFrame("RuneLite");
        window.setUndecorated(true);
        window.add(sidebar);
        window.setSize(240, height);
        window.setVisible(true);
        window.toFront();
        window.requestFocus();
    }

    public String apply(int tick, int hp, int x, int z) throws Exception {
        return apply(tick, hp, x, z, 0);
    }

    public String apply(int tick, int hp, int x, int z, int offset) throws Exception {
        client.setTickCount(tick);
        client.getBoostedSkillLevels()[Skill.HITPOINTS.ordinal()] = hp;
        Player player = client.getLocalPlayer();
        // Client coordinates use 128 units per tile and a north-positive Y axis.
        // The multipliers match the coordinate stores in this build's Actor.
        east.setInt(player, ((30 + offset + x) * 128 + 64) * 95989483);
        north.setInt(player, ((36 + offset - z) * 128 + 64) * -690795953);
        bus.post(new GameTick());
        host.tick();
        SwingUtilities.invokeLater(() -> sidebar.updateStats(tick, hp));
        return observed + "," + health + "," + (position.getSceneX() - 30 - offset) + "," +
            (36 + offset - position.getSceneY()) + "," + showCoordinates() + "," + showTiles() + "," + showHealth() + "," + showShadow() + "," + followPlayer();
    }
}
