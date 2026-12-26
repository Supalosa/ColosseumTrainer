import java.awt.event.HierarchyEvent;
import java.awt.event.HierarchyListener;
import javax.swing.AbstractButton;
import javax.swing.JComponent;
import javax.swing.JLabel;
import javax.swing.plaf.ComponentUI;
import javax.swing.plaf.basic.BasicToggleButtonUI;
import java.util.Set;
import net.runelite.api.Client;
import net.runelite.api.GameObject;
import net.runelite.api.Model;
import net.runelite.api.Renderable;
import net.runelite.api.TileObject;
import net.runelite.client.callback.RenderCallbackManager;
import net.runelite.api.Scene;
import net.runelite.api.Projection;
import net.runelite.client.RuneLite;
import net.runelite.client.config.ConfigManager;
import net.runelite.client.eventbus.Subscribe;
import net.runelite.client.events.ProfileChanged;
import net.runelite.client.plugins.PluginDescriptor;
import net.runelite.client.plugins.PluginManager;
import net.runelite.client.plugins.gpu.GpuPlugin;
import net.runelite.client.plugins.gpu.GpuPluginConfig;

/** The desktop tab owns one CheerpJ X11 connection and one GL context. */
@PluginDescriptor(name="GPU", configName="gpuplugin", tags={"fog", "draw distance"},
    description="GPU rendering stays on for this browser session")
public final class LockedGpu extends GpuPlugin {
    private boolean started;
    private boolean sceneDrawn;
    volatile boolean rendered;
    private final boolean uncapped = Boolean.getBoolean("fortis.browserUncapped");
    private boolean combatActive;
    boolean allowWarmup=true;
    private int savedTarget;

    void setCombatActive(Client game, boolean active) {
        if (!uncapped || active == combatActive) return;
        if (active) {
            savedTarget = injector.getInstance(ConfigManager.class)
                .getConfig(GpuPluginConfig.class).fpsTarget();
        }
        combatActive = active;
        game.setUnlockedFpsTarget(active ? 0 : savedTarget);
    }

    private Client gameClient;
    private final ZoneFrustum frustum=new ZoneFrustum();
    private WebGLZones webgl;
    private WebGLSettings settings;
    private final WebGLFrame frame=new WebGLFrame();
    private final WebGLInterface webglUI=new WebGLInterface();
    private WebGLModels models;
    private boolean stockPasses;
    private boolean composed;

    boolean overlaysActive() {
        return composed && webgl!=null && webgl.activeScene();
    }
    private WebGLGpuPlugin selector;
    private boolean webglFailed;
    private final boolean standalone = Boolean.getBoolean("fortis.webglZones");

    @Override public void swapScene(Scene scene) {
        if (webgl!=null) webgl.clear();
        super.swapScene(scene);
    }

    private void disableWebgl(Exception error) {
        if(models!=null) models.restore();
        webgl=null;
        webglFailed=true;
        WebGLZones.disable();
        System.err.println("[desktop] GPU (WebGL) disabled: "+error);
        error.printStackTrace();
    }

    private ActorUploads uploads;
    private boolean initUploads = Boolean.getBoolean("fortis.actorUploads");

    static void install(PluginManager plugins, WebGLGpuPlugin selector) {
        // RuneLite's class scanner accepts only direct subclasses of Plugin.
        // Use the same child bindings as PluginModule for this GPU subclass.
        var gpu = new LockedGpu();
        gpu.selector=selector;
        gpu.injector = RuneLite.getInjector().createChildInjector(binder -> {
            binder.bind(LockedGpu.class).toInstance(gpu);
            binder.install(gpu);
        });
        plugins.add(gpu);
        plugins.setPluginEnabled(gpu, true);
        var config = gpu.injector.getInstance(ConfigManager.class);
        // Avoid multisample resolves on every browser frame by default.
        // An explicit GPU setting or profile import still takes precedence.
        if (Boolean.getBoolean("fortis.browser") && config.getConfiguration("gpu","antiAliasingMode") == null)
            config.setConfiguration("gpu","antiAliasingMode","DISABLED");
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

    private final FrameTiming timing = FrameTiming.INSTANCE;

    @Override public void preSceneDraw(Scene scene, Projection projection, float x, float y, float z,
            float pitch, float yaw, int min, int level, int max, Set<Integer> roofs) {
        frustum.end();
        if (timing != null && scene.getWorldViewId() == 0) timing.beginScene(x,y,z,pitch,yaw);
        if (webgl!=null) webgl.finishPass();
        if (scene.getWorldViewId()==0 && !webglFailed) {
            // Apply switches only between frames, never halfway through a pass.
            boolean enabled=selector==null ? standalone : selector.enabled;
            if (!enabled && webgl!=null) {
                webgl.clear();
                webgl=null;
            }
            if (enabled && webgl==null) try {
                gameClient=injector.getInstance(Client.class);
                if (models==null) models=new WebGLModels(injector.getInstance(RenderCallbackManager.class),gameClient);
                if (settings==null) {
                    settings=new WebGLSettings(injector.getInstance(ConfigManager.class).getConfig(GpuPluginConfig.class));
                    injector.getInstance(net.runelite.client.eventbus.EventBus.class).register(settings);
                }
                webgl=new WebGLZones(this,gameClient,settings);
            } catch (ReflectiveOperationException | RuntimeException ex) {
                disableWebgl(ex);
            }
        }
        boolean top=scene.getWorldViewId()==0;
        if (top && webgl!=null) try { settings.refresh(); }
        catch (RuntimeException e) { disableWebgl(e); }
        boolean fast=top && webgl!=null && frame.begin(this,settings,scene,x,y,z,pitch,yaw,min,level,max,roofs);
        if (top) stockPasses=!fast;
        if (!fast) {
            super.preSceneDraw(scene,projection,x,y,z,pitch,yaw,min,level,max,roofs);
            if (top && webgl!=null) frame.capture(this,scene);
        }
        if (top && webgl!=null) {
            try {
                webgl.frame(scene,x,y,z,pitch,yaw,min,level,max,roofs);
                models.begin(scene,max,webgl.generation());
                if (allowWarmup && usingWebGL(scene)) models.warm();
            } catch (ReflectiveOperationException | RuntimeException ex) {
                disableWebgl(ex);
            }
        }
        if (usingWebGL(scene)) {
            if (fast && WasmFiles.ENABLED) frustum.begin(gameClient,(eu)scene,x,y,z,pitch,yaw);
            if (timing!=null && top) timing.sceneReady();
            return;
        }
        if(initUploads) {
            initUploads=false;
            try { uploads=new ActorUploads(this,injector.getInstance(Client.class)); }
            catch (ReflectiveOperationException | RuntimeException e) { disableUploads(e); }
        }
        if(uploads!=null) uploads.camera(scene,x,y,z,pitch,yaw,combatActive && WasmFiles.ENABLED);
    }

    private boolean usingWebGL(Scene scene) { return webgl!=null && webgl.active(scene); }

    @Override public boolean zoneInFrustum(int x,int z,int high,int low) {
        if (timing!=null) timing.firstZone();
        return frustum.visible(x,z,high,low);
    }

    @Override public void drawZoneOpaque(Projection view, Scene scene, int x, int y) {
        boolean handled=false;
        if (webgl!=null) try { handled=webgl.render(scene,x,y); }
        catch (ReflectiveOperationException | RuntimeException ex) { disableWebgl(ex); }
        if (!handled) {
            if (webgl!=null) webgl.finishPass();
            super.drawZoneOpaque(view,scene,x,y);
        }
        if(usingWebGL(scene)) models.zone(scene,x,y);
        if(!usingWebGL(scene) && uploads!=null) try { uploads.zone(scene,x,y); }
        catch (ReflectiveOperationException | RuntimeException ex) { disableUploads(ex); }
    }

    @Override public void drawPass(Projection view, Scene scene, int pass) {
        frustum.end();
        if (webgl!=null) webgl.finishPass();
        if (usingWebGL(scene)) {
            if (pass==PASS_OPAQUE) {
                long start=timing==null ? 0 : System.nanoTime();
                try { models.draw(scene); }
                catch (RuntimeException ex) { disableWebgl(ex); }
                if (timing!=null) {
                    long now=System.nanoTime();
                    timing.submitted(now);
                    timing.submitTime=now-start;
                    timing.tempTime+=timing.submitTime;
                }
            }
            if (!stockPasses) return;
        }
        super.drawPass(view,scene,pass);
    }

    @Override public void drawZoneAlpha(Projection view, Scene scene, int level, int x, int z) {
        if (webgl!=null) try {
            if (webgl.renderAlpha(scene,x,z,level)) return;
        } catch (ReflectiveOperationException | RuntimeException ex) { disableWebgl(ex); }
        super.drawZoneAlpha(view,scene,level,x,z);
    }

    @Override public void drawDynamic(int thread,Projection view,Scene scene,TileObject obj,
            Renderable renderable,Model model,int angle,int x,int y,int z) {
        if (usingWebGL(scene)) {
            if (models.add(scene,obj,model,angle,x,y,z,false)) return;
            stockPasses=true;
        }
        super.drawDynamic(thread,view,scene,obj,renderable,model,angle,x,y,z);
    }

    @Override public void drawTemp(Projection projection, Scene scene, GameObject object, Model model,
            int orientation, int x, int y, int z) {
        long start = timing == null ? 0 : System.nanoTime();
        boolean drawn=false;
        if (usingWebGL(scene)) {
            drawn=models.add(scene,object,model,orientation,x,y,z,true);
            if (!drawn) stockPasses=true;
        } else if (uploads!=null) {
            // Restore before RuneLite visibility checks and plugin callbacks.
            // The client normally subtracts this offset while fetching the pose.
            boolean replay = uploads.restoreActor(object,model);
            if (replay) y -= object.getRenderable().getAnimationHeightOffset();
            try { drawn=uploads.draw(projection,scene,object,model,orientation,x,y,z); }
            catch (ReflectiveOperationException | RuntimeException ex) {
                disableUploads(ex);
            }
            if (replay && !drawn) model=object.getRenderable().getModel();
        }
        if (!drawn && model!=null) super.drawTemp(projection, scene, object, model, orientation, x, y, z);
        if (timing != null) timing.tempTime += System.nanoTime() - start;
    }

    private void disableUploads(Exception ex) {
        if(uploads!=null) uploads.restore();
        uploads=null;
        System.err.println("[desktop] Actor upload cache disabled: "+ex);
        ex.printStackTrace();
    }

    @Override public void postSceneDraw(Scene scene) {
        frustum.end();
        if(uploads!=null) uploads.restore();
        if(models!=null) models.restore();
        if (webgl!=null) webgl.finishPass();
        if (!frame.end(scene)) super.postSceneDraw(scene);
        if ((!rendered || timing != null) && scene.getWorldViewId() == 0) {
            sceneDrawn = true;
            if (timing != null) timing.endScene();
        }
    }

    @Override public void draw(int color) {
        long start = timing == null ? 0 : System.nanoTime();
        composed=webgl!=null && webglUI.draw(this,settings,color);
        if (!composed) super.draw(color);
        if (!rendered && sceneDrawn) rendered = true;
        if (timing != null) timing.finish(start, System.nanoTime());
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
