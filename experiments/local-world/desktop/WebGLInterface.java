import java.awt.Image;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import net.runelite.api.Client;
import net.runelite.api.GameState;
import net.runelite.client.plugins.gpu.GpuPlugin;
import net.runelite.client.plugins.gpu.GpuPluginConfig;
import net.runelite.client.plugins.gpu.config.UIScalingMode;
import net.runelite.client.ui.ClientUI;
import net.runelite.client.ui.DrawManager;
import net.runelite.rlawt.AWTContext;
import static org.lwjgl.opengl.GL33C.*;

/** Hand off RuneLite's live UI texture and scene framebuffer to WebGL2.
 * AWT owns the actual display swap and RuneLite's screenshot callbacks. */
final class WebGLInterface {
    private static native int bind();
    private static native int compose(int overlay, int width, int height, int targetWidth,
        int targetHeight, int linear, int intensity);

    private Access access;
    private boolean failed;

    boolean draw(GpuPlugin plugin, int overlay) {
        if (failed) return false;
        try {
            if (access==null) access=new Access(plugin);
            return access.draw(overlay);
        } catch (ReflectiveOperationException | RuntimeException | LinkageError e) {
            // Keep the native renderer available if a future client changes the ABI.
            failed=true;
            System.err.println("[desktop] WebGL UI unavailable: "+e);
            e.printStackTrace();
            return false;
        }
    }

    private static Field field(String name) throws NoSuchFieldException {
        Field f=GpuPlugin.class.getDeclaredField(name);
        f.setAccessible(true);
        return f;
    }

    private static final class Access {
        private final GpuPlugin plugin;
        private final Client client;
        private final ClientUI ui;
        private final DrawManager draws;
        private final GpuPluginConfig config;
        private final AWTContext awt;
        private final Method prepare=GpuPlugin.class.getDeclaredMethod("prepareInterfaceTexture",int.class,int.class);
        private final Method screenshot=GpuPlugin.class.getDeclaredMethod("screenshot");
        private final Field textures=field("textureArrayId"), valid=field("sceneFboValid"),
            framebuffer=field("fboScene"), program=field("glUiProgram"),
            sceneWidth=field("lastStretchedCanvasWidth"), sceneHeight=field("lastStretchedCanvasHeight");
        private final int texture, vao;
        private int boundScene=-1, boundProgram=-1, boundOutput=-1, boundWidth, boundHeight;

        Access(GpuPlugin plugin) throws ReflectiveOperationException {
            this.plugin=plugin;
            client=(Client)field("client").get(plugin);
            ui=(ClientUI)field("clientUI").get(plugin);
            draws=(DrawManager)field("drawManager").get(plugin);
            config=(GpuPluginConfig)field("config").get(plugin);
            awt=(AWTContext)field("awtContext").get(plugin);
            texture=field("interfaceTexture").getInt(plugin);
            vao=field("vaoUiHandle").getInt(plugin);
            screenshot.setAccessible(true);
            prepare.setAccessible(true);
        }

        // Capture actual browser objects only on creation or replacement.
        // LWJGL integer names are not WebGL handles.
        private boolean register(int scene, int output, int shader) {
            glBindFramebuffer(GL_READ_FRAMEBUFFER,scene);
            glBindFramebuffer(GL_DRAW_FRAMEBUFFER,output);
            glBindTexture(GL_TEXTURE_2D,texture);
            glUseProgram(shader);
            glBindVertexArray(vao);
            try {
                return bind()!=0;
            } finally {
                glBindVertexArray(0);
                glUseProgram(0);
                glBindTexture(GL_TEXTURE_2D,0);
                glBindFramebuffer(GL_READ_FRAMEBUFFER,output);
            }
        }

        boolean draw(int overlay) throws ReflectiveOperationException {
            // The original draw lazily loads texture arrays and handles loading screens.
            if (client.getGameState()!=GameState.LOGGED_IN || !valid.getBoolean(plugin)
                    || textures.getInt(plugin)<=0) return false;
            int width=client.getCanvasWidth(), height=client.getCanvasHeight();
            int targetWidth=width, targetHeight=height;
            if (client.isStretchedEnabled()) {
                var dim=client.getStretchedDimensions();
                targetWidth=dim.width;
                targetHeight=dim.height;
            }
            // AWT can resize between scene and UI. Delegate that transition frame.
            if (sceneWidth.getInt(plugin)!=targetWidth || sceneHeight.getInt(plugin)!=targetHeight) return false;
            var scale=ui.getGraphicsConfiguration().getDefaultTransform();
            targetWidth=(int)(targetWidth*scale.getScaleX());
            targetHeight=(int)(targetHeight*scale.getScaleY());
            if (targetWidth<=0 || targetHeight<=0) return false;
            int scene=framebuffer.getInt(plugin), shader=program.getInt(plugin), output=awt.getFramebuffer(false);
            if (scene<=0 || shader<=0 || scene==output) return false;
            if (scene!=boundScene || shader!=boundProgram || output!=boundOutput
                    || boundWidth!=targetWidth || boundHeight!=targetHeight) {
                if (!register(scene,output,shader)) return false;
                boundScene=scene;
                boundProgram=shader;
                boundOutput=output;
                boundWidth=targetWidth;
                boundHeight=targetHeight;
            }
            // WasmGC cannot pass int[] to a JS native. Keep RuneLite's bulk PBO
            // transfer so overlays and every widget arrive in one texture.
            prepare.invoke(plugin,width,height);
            UIScalingMode mode=config.uiScalingMode();
            int linear=mode==UIScalingMode.LINEAR || mode==UIScalingMode.HYBRID ? 1 : 0;
            if (compose(overlay,width,height,targetWidth,targetHeight,linear,config.colorBlindIntensity())==0) {
                boundScene=-1;
                return false;
            }
            awt.swapBuffers();
            draws.processDrawComplete(this::screenshot);
            glBindFramebuffer(GL_FRAMEBUFFER,awt.getFramebuffer(false));
            return true;
        }

        private Image screenshot() {
            try {
                return (Image)screenshot.invoke(plugin);
            } catch (ReflectiveOperationException e) {
                throw new IllegalStateException(e);
            }
        }
    }
}
