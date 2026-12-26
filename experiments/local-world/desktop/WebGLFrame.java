import java.lang.reflect.Field;
import java.util.Set;
import net.runelite.api.Client;
import net.runelite.api.GameState;
import net.runelite.api.Scene;
import net.runelite.api.WorldView;
import net.runelite.client.plugins.gpu.GpuPlugin;
import net.runelite.client.plugins.gpu.GpuPluginConfig;
import net.runelite.client.ui.ClientUI;

/** Bootstrap on RuneLite's FBO, UBO and texture array. A change to the
 * resources or a nested view routes frame setup back through RuneLite. */
final class WebGLFrame {
    private static native int retain();
    // WasmGC splits doubles across argument slots. Keep native arguments 32-bit.
    private static native int start(float x, float y, float z, float pitch, float yaw,
        int cameraYaw, int cameraPitch, int scale, int viewX, int viewY, int width, int height,
        int canvasWidth, int canvasHeight, int stretchedWidth, int stretchedHeight,
        float dpiX, float dpiY, int sky, int fog, int distance, int expanded, float brightness,
        int banding, int light, int tick, int mode, int intensity);
    private static native int finish();

    private static Field field(Class<?> owner, String name) throws NoSuchFieldException {
        Field field=owner.getDeclaredField(name);
        field.setAccessible(true);
        return field;
    }

    // All handles refer to the same pinned plugin instance for this tab.
    private static final class Bindings {
        private final Field root=field(GpuPlugin.class,"root");
        private final Field cx=field(root.getType(),"cameraX");
        private final Field cy=field(root.getType(),"cameraY");
        private final Field cz=field(root.getType(),"cameraZ");
        private final Field low=field(root.getType(),"minLevel");
        private final Field current=field(root.getType(),"level");
        private final Field high=field(root.getType(),"maxLevel");
        private final Field hidden=field(root.getType(),"hideRoofIds");
        private final Field cameraYaw=field(GpuPlugin.class,"cameraYaw");
        private final Field cameraPitch=field(GpuPlugin.class,"cameraPitch");
        private final Field fbo=field(GpuPlugin.class,"fboScene");
        private final Field program=field(GpuPlugin.class,"glProgram");
        private final Field textures=field(GpuPlugin.class,"textureArrayId");
        private final Field valid=field(GpuPlugin.class,"sceneFboValid");
        private final Field width=field(GpuPlugin.class,"lastStretchedCanvasWidth");
        private final Field height=field(GpuPlugin.class,"lastStretchedCanvasHeight");
        private final Field aa=field(GpuPlugin.class,"lastAntiAliasingMode");
        private final Field filter=field(GpuPlugin.class,"lastAnisotropicFilteringLevel");
        private final Client client;
        private final GpuPluginConfig config;
        private final ClientUI ui;
        private int retainedProgram,retainedFbo,retainedTextures;

        Bindings(GpuPlugin gpu) throws ReflectiveOperationException {
            client=(Client)field(GpuPlugin.class,"client").get(gpu);
            config=(GpuPluginConfig)field(GpuPlugin.class,"config").get(gpu);
            ui=(ClientUI)field(GpuPlugin.class,"clientUI").get(gpu);
        }

        boolean capture(GpuPlugin gpu) throws IllegalAccessException {
            retainedProgram=program.getInt(null);
            retainedFbo=fbo.getInt(gpu);
            retainedTextures=textures.getInt(gpu);
            return retainedFbo>0 && retainedProgram>0 && retainedTextures>0 && retain()!=0;
        }

        boolean begin(GpuPlugin gpu, Scene scene, float x, float y, float z, float pitch,
                float yaw, int min, int level, int max, Set<Integer> roofs) throws IllegalAccessException {
            if (client.getGameState()!=GameState.LOGGED_IN || scene.getSkybox()!=null
                || config.numThreads()!=0 || client.getTopLevelWorldView().worldEntities().iterator().hasNext()
                || program.getInt(null)!=retainedProgram || fbo.getInt(gpu)!=retainedFbo
                || textures.getInt(gpu)!=retainedTextures || aa.get(gpu)!=config.antiAliasingMode()
                || filter.getInt(gpu)!=config.anisotropicFilteringLevel() || !valid.getBoolean(gpu)) return false;
            int cw=client.getCanvasWidth(), ch=client.getCanvasHeight();
            var stretch=client.isStretchedEnabled() ? client.getStretchedDimensions() : null;
            if (cw<=0 || ch<=0 || width.getInt(gpu)!=(stretch==null ? cw : stretch.width)
                || height.getInt(gpu)!=(stretch==null ? ch : stretch.height)) return false;

            Object context=root.get(gpu);
            if (context==null) return false;
            // Keep the fallback callbacks and alpha sorting in sync without
            // mapping RuneLite's dynamic VBOs when WebGL owns all models.
            cx.setInt(context,(int)x);
            cy.setInt(context,(int)y);
            cz.setInt(context,(int)z);
            low.setInt(context,min);
            current.setInt(context,level);
            high.setInt(context,max);
            hidden.set(context,roofs);
            int yAngle=client.getCameraYaw(), pAngle=client.getCameraPitch();
            cameraYaw.setInt(gpu,yAngle);
            cameraPitch.setInt(gpu,pAngle);
            int distance=Math.max(0,Math.min(184,config.drawDistance()));
            scene.setDrawDistance(distance);
            var dpi=ui.getGraphicsConfiguration().getDefaultTransform();
            return start(x,y,z,pitch,yaw,yAngle,pAngle,client.getScale(),
                client.getViewportXOffset(),client.getViewportYOffset(),client.getViewportWidth(),
                client.getViewportHeight(),cw,ch,stretch==null ? 0 : stretch.width,
                stretch==null ? 0 : stretch.height,(float)dpi.getScaleX(),(float)dpi.getScaleY(),
                client.getSkyboxColor(),config.fogDepth(),distance,client.getExpandedMapLoading(),
                (float)client.getTextureProvider().getBrightness(),config.smoothBanding()?0:1,
                config.brightTextures()?1:0,client.getGameCycle(),config.colorBlindMode().ordinal(),
                config.colorBlindIntensity())!=0;
        }
    }

    private Bindings bindings;
    private boolean disabled,ready,active;

    void capture(GpuPlugin plugin, Scene scene) {
        if (disabled || scene.getWorldViewId()!=WorldView.TOPLEVEL) return;
        try {
            if (bindings==null) bindings=new Bindings(plugin);
            ready=bindings.capture(plugin);
        } catch (ReflectiveOperationException | RuntimeException | LinkageError e) {
            disable(e);
        }
    }

    boolean begin(GpuPlugin plugin, Scene scene, float x, float y, float z, float pitch,
            float yaw, int min, int level, int max, Set<Integer> roofs) {
        if (!ready || scene.getWorldViewId()!=WorldView.TOPLEVEL) return false;
        try {
            active=bindings.begin(plugin,scene,x,y,z,pitch,yaw,min,level,max,roofs);
            return active;
        } catch (ReflectiveOperationException | RuntimeException | LinkageError e) {
            disable(e);
            return false;
        }
    }

    boolean end(Scene scene) {
        if (!active || scene.getWorldViewId()!=WorldView.TOPLEVEL) return false;
        active=false;
        // We only take over once sceneFboValid is already true.
        try {
            return finish()!=0;
        } catch (RuntimeException | LinkageError e) {
            disable(e);
            return false;
        }
    }

    private void disable(Throwable error) {
        ready=false;
        disabled=true;
        System.err.println("[desktop] Using RuneLite frame setup: "+error);
    }
}
