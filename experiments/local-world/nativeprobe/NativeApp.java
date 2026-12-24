import java.awt.*;
import javax.swing.*;
import net.runelite.api.MainBufferProvider;
import lab.Bridge;

public final class NativeApp {
    private final Bridge bridge;
    private final client game;
    private final Camera camera = new Camera();
    private Engine engine;
    private Avatar avatar;
    private NativeScene region;
    private boolean uploaded;
    private volatile int count;
    private volatile String loading = "Preparing client…";
    private final LocalSession session;
    private volatile int tileX = 1, tileZ = -6;
    private int x = 47*128+64, y = 58*128+64, hp=99;
    private int centerX=x, centerY=y;
    private volatile int actorX, actorY;
    private volatile String gpu = "off";

    public NativeApp() throws Exception {
        bridge = new Bridge();
        game = (client)bridge.client();
        session = new LocalSession(game);
    }

    public void open(int width, int height) throws Exception {
        engine = new Engine(bridge, width - 240, height, this::tick, this::frame);
        var window = new net.runelite.client.ui.ContainableFrame();
        window.setUndecorated(true);
        window.add(game);
        JPanel sidebar = bridge.pluginPanel(window);
        sidebar.setPreferredSize(new Dimension(240,height));
        window.add(sidebar, BorderLayout.EAST);
        window.setSize(width, height);
        window.setVisible(true);
        window.toFront();
        window.requestFocus();
        engine.start();
    }

    public void receive(String envelope) { session.receive(envelope); }

    public String click() { return camera.click.getAndSet(""); }

    public void close() throws Exception {
        engine.stop();
        bridge.close();
    }

    private void tick() {
        bridge.clientTick();
        if (region == null) return;
        session.drain(bridge::serverTick);
        hp = game.getBoostedSkillLevel(net.runelite.api.Skill.HITPOINTS);
        // Read the server tile from the client's path head. The rendered
        // location advances independently via the native actor routines.
        tileX = cd.rz.dc[0] - 46;
        tileZ = 52 - cd.rz.dw[0];
        x = cd.rz.dc[0]*128+64;
        y = cd.rz.dw[0]*128+64;
        av.bi(region.world,cd.rz,1,-1838384275);
        ci.tp(cd.rz,1f);
    }

    private void load() {
        try {
            loading = "Loading player poses…";
            avatar = new Avatar("/app/player.bin");
            loading = "Reading map 7216…";
            CacheSource.load("/app/region.pack");
            loading = "Building terrain…";
            region = new NativeScene(game,true);
            loading = "Placing Colosseum objects…";
            int placed = Objects7216.place(region.scene,16,16);
            if (placed != CacheSource.locations().size()) throw new IllegalStateException("Placed " + placed + " cache objects");
            session.login(region.world);
            session.drain(bridge::serverTick);
            loading = "Rendering arena…";
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private void frame() {
        if (region == null) load();
        try {
            bridge.pumpGpu();
            if (game.isGpu() && !uploaded) {
                GpuFrame.setup(game);
                GpuScene.upload(game,region);
                uploaded = true;
            }
            if (!game.isGpu()) gpu = "off";
            if (game.isGpu()) GpuFrame.begin(game);
        } catch (Exception e) { throw new IllegalStateException(e); }
        bridge.beforeRender();
        long now = System.currentTimeMillis();
        var pos = game.getLocalPlayer().getLocalLocation();
        int px = actorX = pos.getX(), py = actorY = pos.getY();
        if (bridge.followPlayer()) {
            centerX = px;
            centerY = py;
        }
        MainBufferProvider b = (MainBufferProvider)game.getBufferProvider();
        var view = camera.bind(game.getCanvas(), centerX, centerY, game.get3dZoom());
        region.draw(b.getPixels(), b.getWidth(), b.getHeight(), centerX, centerY, view.pitch,
            view.yaw, view.distance, avatar.pose(cd.rz.dn!=0,now), cd.rz.getCurrentOrientation(), px, py);
        Graphics g = b.getImage().getGraphics();
        try {
            overlay(g,view,px,py);
            bridge.draw((Graphics2D)g,b.getImage());
        } finally { g.dispose(); }
        if (game.isGpu()) {
            GpuFrame.present(game);
            gpu = "on";
        }
        count++;
    }

    private void overlay(Graphics g, Camera.Projection view, int px, int py) {
        if (bridge.showTiles()) {
            Polygon poly = new Polygon();
            for (int i = 0; i < 4; i++) {
                Point p = view.project(x + (i==0 || i==3 ? -64 : 64),y + (i<2 ? -64 : 64),0);
                if (p != null) poly.addPoint(p.x,p.y);
            }
            g.setColor(Color.CYAN);
            if (poly.npoints == 4) g.drawPolygon(poly);
        }
        Point feet = view.project(px,py,0);
        if (feet != null && bridge.showShadow()) {
            int radius = Math.max(3,view.zoom*48/view.distance);
            g.setColor(new Color(0,0,0,65));
            g.fillOval(feet.x-radius,feet.y-radius/2,radius*2,radius);
        }
        Point head = view.project(px,py,285);
        if (head != null && bridge.showHealth()) {
            g.setColor(Color.BLACK);
            g.fillRect(head.x-21,head.y,42,6);
            g.setColor(Color.RED);
            g.fillRect(head.x-20,head.y+1,40,4);
            g.setColor(Color.GREEN);
            g.fillRect(head.x-20,head.y+1,hp*40/99,4);
        }
        if (bridge.showCoordinates()) {
            g.setColor(Color.WHITE);
            g.drawString("Tile "+(24+tileX)+", "+(24+tileZ),14,24);
        }
    }

    public String status() {
        String info = engine.status();
        if (count == 0 && !info.contains("failed")) return loading;
        return info + " draws=" + count + " tile=" + tileX + "," + tileZ + " camera=" + camera.status() + bridge.pluginStatus() + " " + "actor=" + actorX + "," + actorY + " " + session.status() + " gpu=" + gpu;
    }
}
