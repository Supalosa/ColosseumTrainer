import java.awt.Graphics;
import java.awt.event.KeyEvent;
import java.awt.event.MouseEvent;
import java.awt.event.MouseWheelEvent;
import java.util.List;
import net.runelite.api.MainBufferProvider;
import net.runelite.api.Renderable;
import net.runelite.api.hooks.Callbacks;
import net.runelite.api.widgets.Widget;
import net.runelite.api.widgets.WidgetItem;

/** WebGL only. Revision 241 calls these hooks after drawing the actual
 * widgets. Keep the scene, input and game callbacks at full rate. */
final class HudCallbacks implements Callbacks {
    final Callbacks hooks;
    private final client game;
    private volatile boolean dirty = true;
    private int tick, x, y, z, pitch, yaw, scale;
    private long expires;
    private boolean reuse, bypass;
    private int hits, passes;

    String stats() {
        return " · HUD reused " + hits + "/" + passes + " passes this wave";
    }

    HudCallbacks(client game) {
        this.game = game;
        hooks = game.kz;
    }

    private static native boolean begin(int layer, int[] pixels, boolean reuse);
    private static native void end(int layer, int[] pixels);

    public void drawScene() {
        hooks.drawScene();
        long now = System.nanoTime();
        // During continuous input or camera movement even collecting a
        // snapshot is wasted work. Refresh on the first stable frame.
        bypass = dirty || game.getTopLevelInterfaceId() != 548 || game.isResized()
            || x != game.getCameraX() || y != game.getCameraY() || z != game.getCameraZ()
            || pitch != game.getCameraPitch() || yaw != game.getCameraYaw() || scale != game.getScale();
        dirty = false;
        reuse = !bypass && now < expires && tick == game.getTickCount();
        if (!reuse) {
            tick = game.getTickCount();
            x = game.getCameraX();
            y = game.getCameraY();
            z = game.getCameraZ();
            pitch = game.getCameraPitch();
            yaw = game.getCameraYaw();
            scale = game.getScale();
            expires = bypass ? 0 : now + 50_000_000L;
        }
    }

    private boolean interactive() {
        return bypass || dirty || game.isMenuOpen() || game.isDraggingWidget() || game.isWidgetSelected()
            || game.getMouseCurrentButton() != 0;
    }

    public void drawAboveOverheads() {
        passes++;
        if (interactive()) {
            expires = 0;
            hooks.drawAboveOverheads();
            return;
        }
        int[] pixels = game.getBufferProvider().getPixels();
        if (begin(0, pixels, reuse)) {
            hits++;
            return;
        }
        // A rerender can enqueue tooltips consumed by the next layer.
        reuse = false;
        hooks.drawAboveOverheads();
        end(0, pixels);
    }

    public void drawInterface(int id, List<WidgetItem> items) {
        if (id == 548) passes++;
        if (id != 548 || interactive()) {
            if (id == 548) expires = 0;
            hooks.drawInterface(id, items);
            return;
        }
        int[] pixels = game.getBufferProvider().getPixels();
        if (begin(1, pixels, reuse)) {
            hits++;
            return;
        }
        hooks.drawInterface(id, items);
        end(1, pixels);
    }

    public void drawLayer(Widget widget, List<WidgetItem> items) { hooks.drawLayer(widget, items); }
    public void draw(MainBufferProvider buffer, Graphics g, int x, int y) { hooks.draw(buffer, g, x, y); }
    public boolean draw(Renderable object, boolean ui) { return hooks.draw(object, ui); }
    public void post(Object event) { hooks.post(event); }
    public void postDeferred(Object event) { hooks.postDeferred(event); }
    public void tick() { hooks.tick(); }
    public void tickEnd() { hooks.tickEnd(); }
    public void frame() { hooks.frame(); }
    public void serverTick() { dirty = true; hooks.serverTick(); }
    public void error(String message, Throwable cause) { hooks.error(message, cause); }
    public void openUrl(String url) { hooks.openUrl(url); }
    public boolean isRuneLiteClientOutdated() { return hooks.isRuneLiteClientOutdated(); }
    public MouseEvent mousePressed(MouseEvent e) { dirty = true; return hooks.mousePressed(e); }
    public MouseEvent mouseReleased(MouseEvent e) { dirty = true; return hooks.mouseReleased(e); }
    public MouseEvent mouseClicked(MouseEvent e) { dirty = true; return hooks.mouseClicked(e); }
    public MouseEvent mouseEntered(MouseEvent e) { dirty = true; return hooks.mouseEntered(e); }
    public MouseEvent mouseExited(MouseEvent e) { dirty = true; return hooks.mouseExited(e); }
    public MouseEvent mouseDragged(MouseEvent e) { dirty = true; return hooks.mouseDragged(e); }
    public MouseEvent mouseMoved(MouseEvent e) { dirty = true; return hooks.mouseMoved(e); }
    public MouseWheelEvent mouseWheelMoved(MouseWheelEvent e) { dirty = true; return hooks.mouseWheelMoved(e); }
    public void keyPressed(KeyEvent e) { dirty = true; hooks.keyPressed(e); }
    public void keyReleased(KeyEvent e) { dirty = true; hooks.keyReleased(e); }
    public void keyTyped(KeyEvent e) { dirty = true; hooks.keyTyped(e); }
}
