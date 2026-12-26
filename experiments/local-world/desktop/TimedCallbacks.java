import com.google.inject.Injector;
import net.runelite.api.Client;
import net.runelite.client.eventbus.EventBus;
import net.runelite.client.ui.overlay.OverlayManager;
import net.runelite.client.ui.overlay.OverlayRenderer;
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

/** Scene cache and optional profiler. Preserve dispatch and input handling in RuneLite's Hooks. */
final class TimedCallbacks implements Callbacks {
    private final Callbacks hooks;
    private final FrameTiming timing;

    private SceneOverlayTiming scene;
    private final SidePanel panel;
    private final ChatPanel chat;
    private final Client game;
    private static final boolean FAST_MAP = Boolean.getBoolean("fortis.fastMinimap");
    private boolean restoreZoom;

    TimedCallbacks(Client game, FrameTiming timing, Injector injector) {
        this.game=game;
        panel=new SidePanel(game);
        chat=new ChatPanel(game);
        this.hooks = game.getCallbacks();
        try {
            OverlayRenderer renderer=injector.getInstance(OverlayRenderer.class);
            if (Boolean.getBoolean("fortis.webglAvailable"))
                OverlayFonts.install(renderer,injector.getInstance(EventBus.class));
            scene = new SceneOverlayTiming(game, timing, injector.getInstance(OverlayManager.class),renderer);
        } catch (ReflectiveOperationException | RuntimeException e) {
            System.err.println("[desktop] Overlay timing unavailable: " + e);
        }
        this.timing = timing;
    }

    public void drawScene() {
        restore();
        panel.beginFrame();
        long start = timing == null ? 0 : System.nanoTime();
        if (scene != null) {
            try {
                scene.draw();
            } catch (ReflectiveOperationException | RuntimeException e) {
                System.err.println("[desktop] Overlay timing unavailable: " + e);
                scene = null;
            }
        }
        if (scene == null) hooks.drawScene();
        if (timing != null) timing.sceneHooks += System.nanoTime() - start;
    }

    public void drawAboveOverheads() {
        if (timing == null) { hooks.drawAboveOverheads(); return; }
        long start = System.nanoTime();
        hooks.drawAboveOverheads();
        long end = System.nanoTime();
        timing.overheadHooks += end - start;
        timing.afterOverheads(end);
    }

    public void drawInterface(int id, List<WidgetItem> items) {
        restore();
        long start = timing==null ? 0 : System.nanoTime();
        if (scene==null || id!=game.getTopLevelInterfaceId() || !scene.drawInterface(id,items))
            hooks.drawInterface(id, items);
        if (timing!=null) {
            long end=System.nanoTime();
            timing.interfaceHooks+=end-start;
            timing.afterInterface(end);
        }
        if (id==162) panel.afterChat();
    }

    private void restore() {
        if (restoreZoom) {
            game.setMinimapZoom(true);
            restoreZoom=false;
        }
        panel.restore();
        chat.restore();
    }

    public void drawLayer(Widget widget, List<WidgetItem> items) {
        restore();
        long start = timing == null ? 0 : System.nanoTime();
        hooks.drawLayer(widget, items);
        if (timing != null) timing.layerHooks += System.nanoTime() - start;
        chat.afterLayer(widget.getId());
        // In revision 243, layer 161:28 immediately precedes the minimap.
        // At four pixels per tile the client already has a full-size map.
        // Use its normal masked rotation and live dots, restoring the zoom
        // setting before dispatching any further layer or interface hooks.
        if (FAST_MAP && widget.getId() == ((161 << 16) | 28) &&
            game.isMinimapZoom() && game.getMinimapZoom() == 4.0 &&
            game.getDrawCallbacks() instanceof LockedGpu && ((LockedGpu)game.getDrawCallbacks()).overlaysActive()) {
            restoreZoom=true;
            game.setMinimapZoom(false);
        }
    }

    public void draw(MainBufferProvider buffer, Graphics g, int x, int y) {
        restore();
        if (timing == null) { hooks.draw(buffer, g, x, y); return; }
        long start = System.nanoTime();
        hooks.draw(buffer, g, x, y);
        timing.topHooks += System.nanoTime() - start;
    }
    public boolean draw(Renderable object, boolean ui) { return hooks.draw(object, ui); }
    public void post(Object event) { hooks.post(event); }
    public void postDeferred(Object event) { hooks.postDeferred(event); }
    public void tick() {
        restore();
        if (timing==null) { hooks.tick(); return; }
        timing.tick();
        long start=System.nanoTime();
        hooks.tick();
        timing.tickHook(start);
    }
    public void tickEnd() {
        if (timing==null) { hooks.tickEnd(); return; }
        long start=System.nanoTime();
        hooks.tickEnd();
        timing.tickHook(start);
        timing.tickEnd();
    }
    public void frame() { if(timing!=null) timing.frame(); hooks.frame(); }
    public void serverTick() { hooks.serverTick(); }
    public void error(String message, Throwable cause) { hooks.error(message, cause); }
    public void openUrl(String url) { hooks.openUrl(url); }
    public boolean isRuneLiteClientOutdated() { return hooks.isRuneLiteClientOutdated(); }
    public MouseEvent mousePressed(MouseEvent e) { return hooks.mousePressed(e); }
    public MouseEvent mouseReleased(MouseEvent e) { return hooks.mouseReleased(e); }
    public MouseEvent mouseClicked(MouseEvent e) { return hooks.mouseClicked(e); }
    public MouseEvent mouseEntered(MouseEvent e) { return hooks.mouseEntered(e); }
    public MouseEvent mouseExited(MouseEvent e) { return hooks.mouseExited(e); }
    public MouseEvent mouseDragged(MouseEvent e) { return hooks.mouseDragged(e); }
    public MouseEvent mouseMoved(MouseEvent e) { return hooks.mouseMoved(e); }
    public MouseWheelEvent mouseWheelMoved(MouseWheelEvent e) { return hooks.mouseWheelMoved(e); }
    public void keyPressed(KeyEvent e) { hooks.keyPressed(e); }
    public void keyReleased(KeyEvent e) { hooks.keyReleased(e); }
    public void keyTyped(KeyEvent e) { hooks.keyTyped(e); }
}
