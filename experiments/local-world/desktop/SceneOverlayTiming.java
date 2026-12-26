import java.awt.Graphics2D;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.AbstractCollection;
import java.util.Collection;
import java.util.Iterator;
import java.util.List;
import net.runelite.api.widgets.WidgetItem;
import net.runelite.api.Client;
import net.runelite.api.MainBufferProvider;
import net.runelite.client.callback.Hooks;
import net.runelite.client.ui.overlay.Overlay;
import net.runelite.client.ui.overlay.OverlayLayer;
import net.runelite.client.ui.overlay.OverlayManager;
import net.runelite.client.ui.overlay.OverlayRenderer;

/** Profile RuneLite 1.13.10's ABOVE_SCENE iteration without replacing any
 * overlays, changing their order or running the renderer once per overlay. */
final class SceneOverlayTiming extends AbstractCollection<Overlay> {
    private static final OverlayLayer LAYER = OverlayLayer.ABOVE_SCENE;
    private final Client game;
    private final FrameTiming timing;
    private final OverlayManager manager;
    private final OverlayRenderer renderer;
    private final Method graphics, layer, render;
    private Collection<Overlay> overlays;
    private PolygonGraphics polygons, interfaceGraphics;
    private boolean useStockInterface;
    private WebGLOverlays commands;
    static final boolean CACHE = Boolean.getBoolean("fortis.tileCache");

    SceneOverlayTiming(Client game, FrameTiming timing, OverlayManager manager, OverlayRenderer renderer)
            throws ReflectiveOperationException {
        this.game = game;
        this.timing = timing;
        this.manager = manager;
        this.renderer = renderer;
        graphics = Hooks.class.getDeclaredMethod("getGraphics", MainBufferProvider.class);
        layer = OverlayManager.class.getDeclaredMethod("getLayer", OverlayLayer.class);
        render = OverlayRenderer.class.getDeclaredMethod("renderOverlays", Graphics2D.class,
            Collection.class, OverlayLayer.class);
        graphics.setAccessible(true);
        layer.setAccessible(true);
        render.setAccessible(true);
    }

    // Same dispatch as Hooks.drawInterface. Keep all plugins on the live UI
    // buffer so menus and other foreground graphics can still cover the dots.
    boolean drawInterface(int id,List<WidgetItem> items) {
        if (useStockInterface || !(game.getDrawCallbacks() instanceof LockedGpu) ||
                !((LockedGpu)game.getDrawCallbacks()).overlaysActive()) return false;
        try {
            var buffer=game.getBufferProvider();
            Graphics2D g=(Graphics2D)graphics.invoke(null,buffer);
            if (interfaceGraphics==null || !interfaceGraphics.matches(g,buffer.getPixels(),buffer.getWidth(),buffer.getHeight())) {
                interfaceGraphics=new PolygonGraphics(g,buffer.getPixels(),buffer.getWidth(),buffer.getHeight());
                interfaceGraphics.cacheDots=true;
            }
        } catch (ReflectiveOperationException | RuntimeException e) {
            useStockInterface=true;
            System.err.println("[desktop] Using RuneLite interface hooks: "+e);
            return false;
        }
        try {
            renderer.renderAfterInterface(interfaceGraphics,id,items);
        } catch (RuntimeException e) {
            // As in Hooks, never replay a partially rendered overlay list.
            e.printStackTrace();
        }
        return true;
    }

    @SuppressWarnings("unchecked")
    void draw() throws ReflectiveOperationException {
        var buffer = game.getBufferProvider();
        Graphics2D g = (Graphics2D)graphics.invoke(null, buffer);
        overlays = (Collection<Overlay>)layer.invoke(manager, LAYER);
        var gpu=game.getDrawCallbacks();
        boolean active=gpu instanceof LockedGpu && ((LockedGpu)gpu).overlaysActive();
        if (active) {
            if (commands==null) commands=new WebGLOverlays();
            active=commands.start(buffer.getWidth(),buffer.getHeight());
        }
        if (CACHE || active) {
            if (polygons == null || !polygons.matches(g,buffer.getPixels(),buffer.getWidth(),buffer.getHeight()))
                polygons = new PolygonGraphics(g,buffer.getPixels(),buffer.getWidth(),buffer.getHeight());
            polygons.begin();
            polygons.webgl=active ? commands : null;
            g = polygons;
        } else polygons=null;
        try {
            render.invoke(renderer, g, this, LAYER);
        } catch (InvocationTargetException e) {
            // Like Hooks.drawScene, log a failed render without drawing twice.
            if (e.getCause() instanceof Error) throw (Error)e.getCause();
            e.getCause().printStackTrace();
        } finally {
            if (active) {
                polygons.webgl=null;
                commands.complete();
            }
            if (timing != null && polygons != null) {
                timing.tileHits = polygons.hits;
                timing.tileDraws = polygons.attempts;
                timing.tileChanged = polygons.changed;
                timing.tileBackground = polygons.background;
                timing.tileBypassed = polygons.bypassed;
            }
            overlays = null;
        }
    }

    public int size() { return overlays.size(); }

    public Iterator<Overlay> iterator() {
        Iterator<Overlay> delegate = overlays.iterator();
        return new Iterator<Overlay>() {
            private Overlay current;
            private long start;

            public boolean hasNext() {
                if (timing != null && current != null) {
                    timing.overlay(current.getClass(), System.nanoTime() - start);
                    current = null;
                }
                return delegate.hasNext();
            }

            public Overlay next() {
                current = delegate.next();
                if (CACHE && polygons != null && polygons.webgl==null) {
                    String name = current.getClass().getName();
                    polygons.tiles = name.equals("net.runelite.client.plugins.groundmarkers.GroundMarkerOverlay")
                        || name.equals("net.runelite.client.game.npcoverlay.NpcOverlay")
                        || name.equals("net.runelite.client.plugins.tileindicators.TileIndicatorsOverlay");
                }
                if (timing != null) start = System.nanoTime();
                return current;
            }
        };
    }
}
