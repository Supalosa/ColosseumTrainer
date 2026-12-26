import java.lang.reflect.Field;
import java.util.Arrays;
import java.util.List;
import net.runelite.api.Client;
import net.runelite.api.Constants;
import net.runelite.api.Perspective;
import net.runelite.api.Scene;
import static org.lwjgl.opengl.GL33C.glBindVertexArray;

/**
 * Uses RuneLite's uploaded alpha VAOs and compact static face centers.
 * The signed client JAR owns the package, so resolve its fields once.
 * Only a replaced Zone needs to register its static models again.
 */
public final class WebGLAlpha {
    private static final int SIDE = Constants.EXTENDED_SCENE_SIZE >> 3;
    private static final int OFFSET = (Constants.EXTENDED_SCENE_SIZE - Constants.SCENE_SIZE) >> 4;
    private static native void orient(int sy,int cy,int sp,int cp,int hue,int sat,int light,int amount);
    private static native void register(int zx,int zz,int hasVao);
    private static native void model(int level,int x,int y,int z,int first,int count,
        int roof,int lx,int lz,int ux,int uz,int radius);
    private static native void faces(int a,int b,int c,int d,int e,int f,int g,int h);
    private static native void temp(int zx,int zz,int level,int x,int y,int z,int first,int count);
    private static native int draw(int zx,int zz,int level);

    private static Field field(Class<?> owner,String name) throws NoSuchFieldException {
        Field f=owner.getDeclaredField(name);
        f.setAccessible(true);
        return f;
    }

    private final Field initialized,glVaoA,alphaModels,vao,level,x,y,z,start,end,roof,lx,lz,ux,uz,radius,packed;
    public WebGLAlpha() throws ReflectiveOperationException {
        Class<?> zone=Class.forName("net.runelite.client.plugins.gpu.Zone");
        initialized=field(zone,"initialized");
        glVaoA=field(zone,"glVaoA");
        alphaModels=field(zone,"alphaModels");
        Class<?> m=Class.forName(zone.getName()+"$AlphaModel");
        vao=field(m,"vao");
        level=field(m,"level");
        x=field(m,"x"); y=field(m,"y"); z=field(m,"z");
        start=field(m,"startpos"); end=field(m,"endpos");
        roof=field(m,"rid");
        lx=field(m,"lx"); lz=field(m,"lz");
        ux=field(m,"ux"); uz=field(m,"uz");
        radius=field(m,"radius"); packed=field(m,"packedFaces");
    }

    private Object[][] zones;
    private final Object[] registered = new Object[SIDE*SIDE];
    private final List<?>[] models = new List<?>[SIDE*SIDE];
    private final int[] staticCount = new int[SIDE*SIDE];
    private final int[] levels = new int[SIDE*SIDE];

    public void clear() {
        Arrays.fill(registered,null);
        Arrays.fill(models,null);
        zones=null;
    }

    public void frame(Client client,Scene scene,Object[][] current) {
        zones=current;
        Arrays.fill(levels,-1);
        int yaw=client.getCameraYaw(),pitch=client.getCameraPitch();
        orient(Perspective.SINE14[yaw],Perspective.COSINE14[yaw],
            Perspective.SINE14[pitch],Perspective.COSINE14[pitch],
            scene.getOverrideHue(),scene.getOverrideSaturation(),scene.getOverrideLuminance(),scene.getOverrideAmount());
    }

    private boolean registerZone(Object zone,int index,int zx,int zz) throws IllegalAccessException {
        if (zone==null || !initialized.getBoolean(zone)) return false;
        int handle=glVaoA.getInt(zone);
        List<?> list=(List<?>)alphaModels.get(zone);
        int count=0;
        if (handle!=0 || registered[index]!=null) {
            if (handle!=0) glBindVertexArray(handle);
            register(zx,zz,handle);
            for (int i=0;i<list.size();i++) {
                Object m=list.get(i);
                int[] faces=(int[])packed.get(m);
                if (faces!=null) {
                    upload(m,faces);
                    count++;
                }
            }
        }
        models[index]=list;
        staticCount[index]=count;
        registered[index]=zone;
        return true;
    }

    public boolean render(int zx,int zz,int plane) throws IllegalAccessException {
        int index=zx*SIDE+zz;
        if (zones==null) return false;
        Object zone=zones[zx][zz];
        zx-=OFFSET; zz-=OFFSET;
        if (levels[index]==-1) {
            if ((zone==null || registered[index]!=zone) && !registerZone(zone,index,zx,zz)) return false;
            // Java fallback ranges are appended after the permanent models.
            // Their 24-byte format differs from static VAOs.
            List<?> list=models[index];
            for (int i=staticCount[index];i<list.size();i++) {
                Object m=list.get(i);
                int first=start.getInt(m);
                glBindVertexArray(vao.getInt(m));
                temp(zx,zz,level.getInt(m),x.getInt(m),y.getInt(m),z.getInt(m),first/6,(end.getInt(m)-first)/6);
            }
        } else if ((levels[index] & (1<<plane))==0) return true;
        // The result includes the nonempty level mask to avoid crossing
        // into WebGL again for the other empty levels of this zone.
        int result=draw(zx,zz,plane);
        if (result==0) return false;
        levels[index]=result>>>1;
        return true;
    }

    private void upload(Object m,int[] p) throws IllegalAccessException {
        int first=start.getInt(m);
        model(level.getInt(m),x.getInt(m),y.getInt(m),z.getInt(m),first/5,(end.getInt(m)-first)/5,
            roof.getInt(m),lx.getInt(m),lz.getInt(m),ux.getInt(m),uz.getInt(m),radius.getInt(m));
        int i=0,n=p.length;
        for (;i+7<n;i+=8) faces(p[i],p[i+1],p[i+2],p[i+3],p[i+4],p[i+5],p[i+6],p[i+7]);
        if (i<n) faces(p[i],i+1<n?p[i+1]:0,i+2<n?p[i+2]:0,i+3<n?p[i+3]:0,
            i+4<n?p[i+4]:0,i+5<n?p[i+5]:0,i+6<n?p[i+6]:0,0);
    }
}
