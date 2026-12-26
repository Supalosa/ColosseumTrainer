import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.IntBuffer;

import java.util.IdentityHashMap;
import net.runelite.api.Actor;
import net.runelite.api.Client;
import net.runelite.api.GameObject;
import net.runelite.api.Model;
import net.runelite.api.Projection;
import net.runelite.api.Renderable;
import net.runelite.api.Scene;
import net.runelite.client.callback.RenderCallbackManager;
import net.runelite.client.plugins.gpu.GpuPlugin;

/**
 * Cache one sorted upload per actor. RuneLite 1.13.10 builds the two streams
 * on the CPU even if the previous frame had the same camera and pose.
 * Keep snapshots and packed ints. VAOs, zones and callbacks stay live.
 */
final class ActorUploads {
    private static final int INTS_PER_FACE = 18;
    private final Client client;
    private boolean moving;
    private int scale;
    private final IdentityHashMap<Renderable,Entry> entries=new IdentityHashMap<>();
    private float cx,cy,cz,pitch,yaw;
    private Scene scene;
    private int camera, cycle;

    // Revision 243 prepares temporary objects on the client thread. Between
    // the opaque zone callback and drawTemp it sorts them by position and
    // calls getModel on each non-model renderable. A model marker avoids
    // rebuilding the same NPC pose twice during one 20 ms client cycle.
    // Keep the local player untouched because it has special sort priority.
    private final fq marker = new fq();
    private final IdentityHashMap<fp,er> pending = new IdentityHashMap<>();
    private final Field temps = java.util.Arrays.stream(rl17.class.getDeclaredFields())
        .filter(f -> f.getName().equals("ej") && f.getType()==java.util.List.class).findFirst().orElseThrow();
    private boolean reuse;
    private int replays;

    boolean restoreActor(GameObject object, Model model) {
        if (model!=marker) return false;
        fp obj=(fp)object;
        obj.ao=pending.remove(obj);
        return true;
    }

    void zone(Scene s,int a,int b) throws IllegalAccessException {
        if(!reuse || s!=scene) return;
        var objects=(java.util.List<?>)temps.get(((eu)s).xd[a][b]);
        for(int i=0;i<objects.size();i++) {
            fp obj=(fp)objects.get(i);
            if(!(obj.ao instanceof net.runelite.api.NPC)) continue;
            Entry e=entries.get(obj.ao);
            if(e==null || e.cycle!=cycle || e.camera!=camera || e.angle!=obj.getModelOrientation()
                || e.x!=obj.getX() || e.z!=obj.getY() || e.y!=obj.getZ()-obj.ao.getAnimationHeightOffset()) continue;
            pending.put(obj,obj.ao);
            obj.ao=marker;
        }
    }
    void restore() {
        if(!pending.isEmpty()) {
            pending.forEach((obj,actor)->obj.ao=actor);
            pending.clear();
        }
    }
    void camera(Scene s,float x,float y,float z,float p,float a,boolean fast) {
        restore();
        if (s!=scene || entries.size()>16) entries.clear();
        moving=s!=scene || x!=cx || y!=cy || z!=cz || p!=pitch || a!=yaw || scale!=client.getScale();
        if (moving) camera++;
        reuse=fast && !moving && cycle==client.getGameCycle() && client.getAnimationInterpolationFilter()==null;
        cycle=client.getGameCycle();
        scale=client.getScale();
        scene=s; cx=x; cy=y; cz=z; pitch=p; yaw=a;
    }

    // The client reuses mutable model arrays, including across different
    // actors. Compare the live prefixes to snapshots, never array identities.
    // Simple primitive loops benchmark faster than Arrays.equals in CheerpJ.
    private static final class Entry {
        int cycle; boolean noDepth;
        int x,y,z,angle,camera,faces,vertices,diameter,radius,tint;
        byte transparency;
        float[] vx,vy,vz;
        int[][] indices=new int[6][];
        byte[][] flags=new byte[4][];
        short[] textures;
        int[][] texIndices=new int[3][];
        IntBuffer solid,alpha;
        boolean matches(Model m,int x,int y,int z,int angle,int camera,int tint) {
            if(this.camera!=camera || this.angle!=angle || this.x!=x || this.y!=y || this.z!=z ||
                faces!=m.getFaceCount() || vertices!=m.getVerticesCount() || diameter!=m.getDiameter() ||
                radius!=m.getRadius() || transparency!=m.getTransparency() || this.tint!=tint) return false;
            return equal(vx,m.getVerticesX()) &&
                equal(vy,m.getVerticesY()) &&
                equal(vz,m.getVerticesZ()) &&
                equal(flags[0],m.getFaceTransparencies()) && equal(flags[1],m.getFaceRenderPriorities()) &&
                equal(flags[2],m.getFaceBias()) &&
                equal(indices[0],m.getFaceIndices1()) && equal(indices[1],m.getFaceIndices2()) &&
                equal(indices[2],m.getFaceIndices3()) && equal(indices[3],m.getFaceColors1()) &&
                equal(indices[4],m.getFaceColors2()) && equal(indices[5],m.getFaceColors3()) && sameTextures(m);
        }
        boolean sameTextures(Model m) {
            short[] t=m.getFaceTextures();
            if(t==null || textures==null) return t==textures;
            for(int i=0;i<faces;i++) if(textures[i]!=t[i]) return false;
            if(!equal(flags[3],m.getTextureFaces())) return false;
            return same(texIndices[0],m.getTexIndices1()) && same(texIndices[1],m.getTexIndices2()) &&
                same(texIndices[2],m.getTexIndices3());
        }
        boolean same(int[] a,int[] b) {
            if(a==null || b==null) return a==b;
            if(a.length!=b.length) return false;
            for(int i=0;i<a.length;i++) if(a[i]!=b[i]) return false;
            return true;
        }
        void tex(int i,int[] data) {
            if(data==null) { texIndices[i]=null; return; }
            if(texIndices[i]==null || texIndices[i].length!=data.length) texIndices[i]=new int[data.length];
            System.arraycopy(data,0,texIndices[i],0,data.length);
        }
        boolean equal(byte[] a,byte[] b) {
            if (a==null || b==null) return a==b;
            for(int i=0;i<faces;i++) if(a[i]!=b[i]) return false;
            return true;
        }
        boolean equal(int[] a,int[] b) {
            for(int i=0;i<faces;i++) if(a[i]!=b[i]) return false;
            return true;
        }
        boolean equal(float[] a,float[] b) {
            for(int i=0;i<vertices;i++) if(a[i]!=b[i]) return false;
            return true;
        }
        void store(Model m,int x,int y,int z,int angle,int camera,int tint) {
            this.x=x; this.y=y; this.z=z; this.angle=angle; this.camera=camera; this.tint=tint;
            faces=m.getFaceCount(); vertices=m.getVerticesCount(); diameter=m.getDiameter();
            radius=m.getRadius(); transparency=m.getTransparency();
            if(vx==null || vx.length<vertices) {
                vx=new float[vertices]; vy=new float[vertices]; vz=new float[vertices];
            }
            System.arraycopy(m.getVerticesX(),0,vx,0,vertices);
            System.arraycopy(m.getVerticesY(),0,vy,0,vertices);
            System.arraycopy(m.getVerticesZ(),0,vz,0,vertices);
            copy(0,m.getFaceIndices1()); copy(1,m.getFaceIndices2()); copy(2,m.getFaceIndices3());
            copy(3,m.getFaceColors1()); copy(4,m.getFaceColors2()); copy(5,m.getFaceColors3());
            copy(0,m.getFaceTransparencies()); copy(1,m.getFaceRenderPriorities()); copy(2,m.getFaceBias());
            if(m.getFaceTextures()==null) textures=null;
            else {
                if(textures==null || textures.length<faces) textures=new short[faces];
                System.arraycopy(m.getFaceTextures(),0,textures,0,faces);
                copy(3,m.getTextureFaces());
                tex(0,m.getTexIndices1()); tex(1,m.getTexIndices2()); tex(2,m.getTexIndices3());
            }
        }
        void copy(int i,int[] a) {
            if(indices[i]==null || indices[i].length<faces) indices[i]=new int[faces];
            else if(equal(indices[i],a)) return;
            System.arraycopy(a,0,indices[i],0,faces);
        }
        void copy(int i,byte[] a) {
            if(a==null) { flags[i]=null; return; }
            if(flags[i]==null || flags[i].length<faces) flags[i]=new byte[faces];
            System.arraycopy(a,0,flags[i],0,faces);
        }
    }
    // Resolve the pinned plugin's package-private buffer access just once.
    // LockedGpu falls back to the normal draw callback if the API changes.
    private static Field field(Class<?> type,String name) throws ReflectiveOperationException {
        Field f=type.getDeclaredField(name); f.setAccessible(true); return f;
    }
    private static Method method(Class<?> type,String name,Class<?>... args) throws ReflectiveOperationException {
        Method m=type.getDeclaredMethod(name,args); m.setAccessible(true); return m;
    }
    private final GpuPlugin gpu;
    private final Field threads,opaque,transparent,vbo,vb,vaoId,uploader,root,projection,zones,maxLevel;
    private final Method get,upload,range,addAlpha;
    private final RenderCallbackManager callbacks;
    ActorUploads(GpuPlugin gpu, Client client) throws ReflectiveOperationException {
        this.gpu=gpu;
        this.client=client;
        threads=field(GpuPlugin.class,"rts");
        var type=threads.getType().getComponentType();
        opaque=field(type,"vaoO"); transparent=field(type,"vaoA");
        get=method(opaque.getType(),"get",int.class);
        vbo=field(get.getReturnType(),"vbo");
        vb=field(vbo.getType(),"vb");
        vaoId=field(get.getReturnType(),"vao");
        range=method(get.getReturnType(),"addRange",float[].class,Scene.class,int.class);
        root=field(GpuPlugin.class,"root");
        zones=field(root.getType(),"zones");
        maxLevel=field(root.getType(),"maxLevel");
        projection=field(root.getType(),"projection");
        addAlpha=method(zones.getType().getComponentType().getComponentType(),"addTempAlphaModel",
            int.class,int.class,int.class,int.class,int.class,int.class,int.class);
        uploader=field(type,"modelUploader");
        upload=method(uploader.getType(),"uploadSortedModel",type,Projection.class,Model.class,
            int.class,int.class,int.class,int.class,int.class,int.class,int.class,IntBuffer.class,IntBuffer.class,boolean.class);
        callbacks=(RenderCallbackManager)field(GpuPlugin.class,"renderCallbackManager").get(gpu);
        System.out.println("[desktop] caching actors");
    }
    private final boolean verify=Boolean.getBoolean("fortis.verifyModels");
    private IntBuffer checkSolid,checkAlpha;
    private void check(IntBuffer actual,IntBuffer expected) {
        if(actual.position()!=expected.position()) throw new IllegalStateException("upload size mismatch");
        for(int i=0;i<actual.position();i++)
            if(actual.get(i)!=expected.get(i)) throw new IllegalStateException("upload mismatch at "+i);
    }
    private int verified;
    boolean draw(Projection view,Scene s,GameObject obj,Model m,int angle,int x,int y,int z) throws ReflectiveOperationException {
        boolean replay=m==marker;
        if(replay && verify) m=obj.getRenderable().getModel();
        // Small effects and a turning camera rarely benefit from reuse.
        if(!replay && (moving || s!=scene || s.getWorldViewId()!=0 || m.getFaceCount()<300 || m.getFaceCount()>8192))
            return false;
        Renderable actor=obj.getRenderable();
        if(!(actor instanceof Actor)) return false;
        boolean noDepth=actor.getRenderMode()==Renderable.RENDERMODE_SORTED_NO_DEPTH;
        if(!replay && !noDepth && m.getFaceTransparencies()==null && m.getTransparency()==0) return false;
        Object context=root.get(gpu);
        if(context==null || !callbacks.drawObject(s,obj)) return true;
        if(!replay || verify) m.calculateBoundsCylinder();
        int tint=m.getOverrideAmount()<<24 | (m.getOverrideHue()&255)<<16 |
            (m.getOverrideSaturation()&255)<<8 | m.getOverrideLuminance()&255;
        Entry e=entries.computeIfAbsent(actor,k->new Entry());
        Object thread=((Object[])threads.get(gpu))[0];
        int size=(replay?e.faces:m.getFaceCount())*INTS_PER_FACE;
        boolean hit=replay || e.noDepth==noDepth && e.matches(m,x,y,z,angle,camera,tint);
        if(hit) {
            if(verify) {
                if(checkSolid==null || checkSolid.capacity()<size) {
                    checkSolid=IntBuffer.allocate(size); checkAlpha=IntBuffer.allocate(size);
                }
                upload.invoke(uploader.get(thread),thread,view,m,angle,x,y,z,(int)cx,(int)cy,(int)cz,checkSolid.clear(),checkAlpha.clear(),noDepth);
                check(e.solid,checkSolid);
                check(e.alpha,checkAlpha);
                if(replay && ++replays%500==0)
                    System.out.println("[desktop] verified NPC pose reuses="+replays);
                if (++verified%500==0) System.out.println("[desktop] verified actor uploads="+verified);
            }
        }
        else {
            if(e.solid==null || e.solid.capacity()<size) {
                e.solid=IntBuffer.allocate(size); e.alpha=IntBuffer.allocate(size);
            }
            upload.invoke(uploader.get(thread),thread,view,m,angle,x,y,z,(int)cx,(int)cy,(int)cz,e.solid.clear(),e.alpha.clear(),noDepth);
            e.noDepth=noDepth;
            e.store(m,x,y,z,angle,camera,tint);
        }

        e.cycle=cycle;
        // Each visible actor still needs fresh draw ranges and alpha ordering.
        // The main scene has five padded 8-tile zones on each side.
        Object vao=get.invoke(opaque.get(thread),size*4);
        Object alpha=get.invoke(transparent.get(thread),size*4);
        ((IntBuffer)vb.get(vbo.get(vao))).put(e.solid.array(),0,e.solid.position());
        range.invoke(vao,projection.get(context),s,noDepth ? Renderable.RENDERMODE_SORTED_NO_DEPTH : 0);
        if(e.alpha.position()>0) {
            IntBuffer target=(IntBuffer)vb.get(vbo.get(alpha));
            int start=target.position();
            target.put(e.alpha.array(),0,e.alpha.position());
            Object zone=((Object[][])zones.get(context))[(obj.getX()>>10)+5][(obj.getY()>>10)+5];
            addAlpha.invoke(zone,vaoId.getInt(alpha),start,target.position(),Math.min(maxLevel.getInt(context),obj.getPlane()),
                x&1023,y-actor.getModelHeight(),z&1023);
        }
        return true;
    }
}
