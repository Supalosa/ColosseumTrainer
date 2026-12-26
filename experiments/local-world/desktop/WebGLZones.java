import java.lang.reflect.Field;
import java.util.Set;
import net.runelite.api.Client;
import net.runelite.api.Constants;
import net.runelite.api.GameState;
import net.runelite.api.Scene;
import net.runelite.client.plugins.gpu.GpuPlugin;
import static org.lwjgl.opengl.GL33C.glBindVertexArray;

/** Adapter for the pinned 1.13.10 top-level scene. RuneLite owns
 * static geometry upload, plugin filtering and static VAO lifetime. */
final class WebGLZones {
    private static final int SIDE = Constants.EXTENDED_SCENE_SIZE / 8;
    private static final int OFFSET = (Constants.EXTENDED_SCENE_SIZE - Constants.SCENE_SIZE) / 16;
    private static native int begin(int mode,float x,float y,float z,float pitch,float yaw,
        int width,int height,int scale,int min,int level,int max,int sky,int fog,int distance,
        int expanded,float brightness,int banding,int light,int tick,float intensity);
    static native void disable();
    private static native void reset();
    private static native void finish();
    private static native void hide(int id);
    private static native void register(int key,int a,int b,int c,int d);
    private static native void roof(int key,int level,int id,int start,int end);
    private static native int draw(int key,int x,int z);

    final WebGLAlpha alpha=new WebGLAlpha();
    private final GpuPlugin plugin;
    private final Client client;
    private final WebGLSettings config;
    private final Field root, zones, ready, vao, levels, ids, starts, ends;
    private final Object[] registered = new Object[SIDE*SIDE];
    private Object[][] current;
    private Scene active;
    private int generation;
    private boolean drawing;

    private boolean blending;

    boolean renderAlpha(Scene scene,int x,int z,int level) throws IllegalAccessException {
        if (drawing) finishPass();
        if (active==scene && alpha.render(x,z,level)) {
            blending=true;
            return true;
        }
        finishPass();
        return false;
    }

    void finishPass() {
        if (drawing || blending) finish();
        blending=false;
        drawing=false;
    }

    WebGLZones(GpuPlugin plugin, Client client, WebGLSettings config) throws ReflectiveOperationException {
        this.plugin=plugin;
        this.client=client;
        this.config=config;
        root=field(GpuPlugin.class,"root");
        zones=field(root.getType(),"zones");
        Class<?> type=zones.getType().getComponentType().getComponentType();
        ready=field(type,"initialized");
        vao=field(type,"glVao");
        levels=field(type,"levelOffsets");
        ids=field(type,"rids");
        starts=field(type,"roofStart");
        ends=field(type,"roofEnd");
    }

    private static Field field(Class<?> owner,String name) throws ReflectiveOperationException {
        Field f=owner.getDeclaredField(name);
        f.setAccessible(true);
        return f;
    }

    void clear() {
        finishPass();
        java.util.Arrays.fill(registered,null);
        current=null;
        active=null;
        alpha.clear();
        reset();
    }

    void frame(Scene scene,float x,float y,float z,float pitch,float yaw,
            int min,int level,int max,Set<Integer> hidden) throws IllegalAccessException {
        active=null;
        Object context=root.get(plugin);
        if (context==null || client.getGameState()!=GameState.LOGGED_IN) return;
        int id=begin(config.mode,x,y,z,pitch,yaw,client.getViewportWidth(),
            client.getViewportHeight(),client.getScale(),min,level,max,client.getSkyboxColor(),
            config.fog,scene.getDrawDistance(),client.getExpandedMapLoading(),
            (float)client.getTextureProvider().getBrightness(),config.banding,
            config.light,client.getGameCycle(),config.intensity);
        if (id==0) return;
        Object[][] next=(Object[][])zones.get(context);
        if (next!=current || id!=generation) {
            clear();
            current=next;
            generation=id;
        }
        for (int roofId:hidden) hide(roofId);
        alpha.frame(client,scene,current);
        active=scene;
    }

    int generation() { return generation; }
    boolean activeScene() { return active!=null; }
    boolean active(Scene scene) { return active==scene; }

    boolean render(Scene scene,int x,int z) throws IllegalAccessException {
        if (blending) finishPass();
        if (active!=scene) return false;
        Object zone=current[x][z];
        int key=x*SIDE+z;
        if (zone==null) return false;
        if (registered[key]!=zone) {
            if (!ready.getBoolean(zone)) return false;
            int handle=vao.getInt(zone);
            if (handle==0) return true;
            int[] offsets=(int[])levels.get(zone);
            // Resolve the actual browser VAO once, without assuming that
            // LWJGL object names are WebGL handles. Rebuilds replace Zone.
            glBindVertexArray(handle);
            register(key,offsets[0],offsets[1],offsets[2],offsets[3]);
            int[][] r=(int[][])ids.get(zone), a=(int[][])starts.get(zone), b=(int[][])ends.get(zone);
            for (int i=0;i<r.length;i++)
                for (int j=0;j<r[i].length;j++)
                    if (r[i][j]>0) roof(key,i,r[i][j],a[i][j],b[i][j]);
            registered[key]=zone;
        }
        if (draw(key,x-OFFSET,z-OFFSET)==0) return false;
        drawing=true;
        return true;
    }
}
