import java.util.Arrays;
import java.util.Set;
import net.runelite.api.GameObject;
import net.runelite.api.Model;
import net.runelite.api.Projection;
import net.runelite.api.Scene;
import net.runelite.api.SceneTileModel;
import net.runelite.api.hooks.DrawCallbacks;

/** Opt-in, fixed Fortis scene experiment. Keep the stock GL context alive so
 * setup, defeat and retry still use RuneLite's regular renderer. */
final class RendererProbe implements DrawCallbacks {
    private final client game;
    private final FrameTiming timing = FrameTiming.INSTANCE;
    private LockedGpu stock;
    private volatile String mode;
    String mode() { return mode; }
    private int target;
    volatile String selected = "stock";

    RendererProbe(client game) { this.game = game; }

    void update(boolean active) {
        if (active == (stock != null)) return;
        if (active) {
            stock = (LockedGpu)game.getDrawCallbacks();
            mode = selected;
            if ("webgl".equals(mode) && Boolean.getBoolean("fortis.cacheHud"))
                game.kz = new HudCallbacks(game);
            target = net.runelite.client.RuneLite.getInjector()
                    .getInstance(net.runelite.client.config.ConfigManager.class)
                    .getConfig(net.runelite.client.plugins.gpu.GpuPluginConfig.class).fpsTarget();
            if (!"stock".equals(mode)) game.setDrawCallbacks(this);
            game.setUnlockedFpsTarget(0);
        } else {
            if (game.kz instanceof HudCallbacks) game.kz = ((HudCallbacks)game.kz).hooks;
            game.setDrawCallbacks(stock);
            game.setUnlockedFpsTarget(target);
            stock = null;
        }
    }

    private Scene litScene;
    private float litBrightness;
    private int[] ground;

    @Override public void swapScene(Scene scene) {
        litScene = null;
        stock.swapScene(scene);
    }

    // Region 7216. Use the client's corner lighting, including the occlusion
    // cast by walls and pillars. Unloaded or textured tiles keep their mesh RGB.
    private void loadGround(Scene scene) {
        var tiles = scene.getTiles()[0];
        ground = new int[64*64*4];
        Arrays.fill(ground, -1);
        for (int x=0; x<64; x++) {
            int sx=1792+x-scene.getBaseX();
            if (sx<0 || sx>=tiles.length) continue;
            for (int z=0; z<64; z++) {
                int sz=3072+z-scene.getBaseY();
                if (sz<0 || sz>=tiles[sx].length) continue;
                var tile=tiles[sx][sz];
                if (tile==null) continue;
                int i=(z*64+x)*4;
                var paint=tile.getSceneTilePaint();
                if (paint==null) {
                    var model=tile.getSceneTileModel();
                    if (model!=null) loadCorners(i,model);
                    continue;
                }
                if (paint.getTexture()>=0) continue;
                ground[i]=paint.getSwColor();
                ground[i+1]=paint.getSeColor();
                ground[i+2]=paint.getNwColor();
                ground[i+3]=paint.getNeColor();
            }
        }
        litScene=scene;
        litBrightness=camera[13];
    }

    // Shaped tiles use triangle colours. Their first four vertices run
    // SW, SE, NE, NW, while the ground packet uses row-major SW, SE, NW, NE.
    private void loadCorners(int offset, SceneTileModel model) {
        int[] textures=model.getTriangleTextureId();
        int[] a=model.getFaceX(), b=model.getFaceY(), c=model.getFaceZ();
        int[] ca=model.getTriangleColorA(), cb=model.getTriangleColorB(), cc=model.getTriangleColorC();
        for (int i=0; i<a.length; i++) {
            if (ca[i]==12345678 || (textures!=null && textures[i]>=0)) continue;
            corner(offset,a[i],ca[i]);
            corner(offset,b[i],cb[i]);
            corner(offset,c[i],cc[i]);
        }
    }

    private void corner(int offset,int vertex,int hsl) {
        if (vertex<4) ground[offset+(vertex<2 ? vertex : 5-vertex)]=hsl;
    }

    // Packed as x[], y[], z[] per model and an integer header followed by
    // three index arrays and three colour arrays. Copy immediately because
    // the client reuses its animated model scratch buffers between actors.
    private float[] positions = new float[65536];
    private int[] faces = new int[262144];
    private byte[] alpha = new byte[65536];
    private int pos, used, triangles;
    private final float[] camera = new float[14];

    @Override public void preSceneDraw(Scene scene, Projection projection, float x, float y, float z,
            float pitch, float yaw, int min, int level, int max, Set<Integer> roofs) {
        if (scene.getWorldViewId() != 0) return;
        timing.beginScene();
        pos = used = triangles = 0;
        camera[0]=x; camera[1]=y; camera[2]=z;
        camera[3]=pitch; camera[4]=yaw; camera[5]=game.getScale();
        camera[6]=scene.getBaseX(); camera[7]=scene.getBaseY();
        camera[8]=game.getViewportXOffset(); camera[9]=game.getViewportYOffset();
        camera[10]=game.getViewportWidth(); camera[11]=game.getViewportHeight();
        camera[12]=game.getTopLevelWorldView().getTileHeights()[0][1822-scene.getBaseX()][3108-scene.getBaseY()];
        camera[13]=(float)game.getTextureProvider().getBrightness();
        if ("webgl".equals(mode) && (litScene!=scene || litBrightness!=camera[13])) loadGround(scene);
    }

    @Override public void drawTemp(Projection projection, Scene scene, GameObject object, Model model,
            int orientation, int x, int y, int z) {
        if ("empty".equals(mode)) return;
        long start = System.nanoTime();
        int n=model.getVerticesCount(), f=model.getFaceCount();
        if (triangles+f > alpha.length) alpha=Arrays.copyOf(alpha,(triangles+f)*2);
        byte[] trans=model.getFaceTransparencies();
        if (trans==null) Arrays.fill(alpha,triangles,triangles+f,(byte)0);
        else System.arraycopy(trans,0,alpha,triangles,f);
        triangles+=f;
        if (pos+3*n > positions.length) positions=Arrays.copyOf(positions, (pos+3*n)*2);
        if (used+8+6*f > faces.length) faces=Arrays.copyOf(faces, (used+8+6*f)*2);
        faces[used++]=n; faces[used++]=f; faces[used++]=orientation;
        faces[used++]=x; faces[used++]=y; faces[used++]=z;
        faces[used++]=model.getTransparency() & 255;
        // Signed -1 in a tint channel means keep that channel unchanged.
        faces[used++]=(model.getOverrideAmount()<<24) | ((model.getOverrideHue()&255)<<16)
            | ((model.getOverrideSaturation()&255)<<8) | (model.getOverrideLuminance()&255);
        System.arraycopy(model.getVerticesX(),0,positions,pos,n);
        System.arraycopy(model.getVerticesY(),0,positions,pos+n,n);
        System.arraycopy(model.getVerticesZ(),0,positions,pos+2*n,n);
        pos+=3*n;
        append(model.getFaceIndices1(),f); append(model.getFaceIndices2(),f); append(model.getFaceIndices3(),f);
        append(model.getFaceColors1(),f); append(model.getFaceColors2(),f); append(model.getFaceColors3(),f);
        timing.tempTime += System.nanoTime()-start;
    }

    private void append(int[] values,int length) {
        System.arraycopy(values,0,faces,used,length);
        used+=length;
    }

    @Override public void postSceneDraw(Scene scene) {
        if (scene.getWorldViewId()==0) timing.endScene();
    }

    private static native void submit(float[] camera, float[] positions, int[] faces,
            int used, byte[] alpha, int[] pixels, int width, int height, int color, int[] ground);

    @Override public void draw(int color) {
        long start=System.nanoTime();
        if (!"empty".equals(mode)) {
            var ui=game.getBufferProvider();
            submit(camera,positions,faces,used,alpha,ui.getPixels(),ui.getWidth(),ui.getHeight(),color,ground);
            ground=null;
        }
        timing.finish(start,System.nanoTime());
    }
}
