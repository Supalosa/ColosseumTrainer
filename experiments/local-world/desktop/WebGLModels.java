import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.IntBuffer;
import java.nio.ShortBuffer;
import net.runelite.api.GameObject;
import net.runelite.api.Model;
import net.runelite.api.Renderable;
import net.runelite.api.Scene;
import net.runelite.api.TileObject;
import net.runelite.client.callback.RenderCallbackManager;
import static org.lwjgl.opengl.GL33C.*;

/** Snapshot the active portions of the client's reused model arrays before
 * the next getModel call. One contiguous transfer per opaque pass. */
final class WebGLModels {
    private final RenderCallbackManager callbacks;
    private ByteBuffer data;
    private FloatBuffer floats;
    private IntBuffer words;
    private ShortBuffer shorts;
    private int maxLevel;
    private int scratch;
    private WebGLPoses poses;
    WebGLModels(RenderCallbackManager callbacks,net.runelite.api.Client client) {
        this(callbacks);
        if (WasmFiles.ENABLED && Boolean.getBoolean("fortis.actorUploads")) try {
            poses=new WebGLPoses(client);
        } catch (RuntimeException e) { disablePoses(e); }
    }
    void restore() { if (poses!=null) poses.restore(); }
    private void disablePoses(Exception e) {
        restore();
        poses=null;
        System.err.println("[desktop] WebGL pose cache disabled: "+e);
    }
    void zone(Scene scene,int x,int y) {
        if(poses!=null) try { poses.zone(scene,x,y); }
        catch(RuntimeException e) { disablePoses(e); }
    }

    private static native void stage(int bytes);
    private static native int prime();
    private static native int submit(int h,int s,int l,int a);

    WebGLModels(RenderCallbackManager callbacks) {
        this.callbacks=callbacks;
        reserve(1<<20);
    }

    private void reserve(int bytes) {
        if (data!=null && data.remaining()>=bytes) return;
        int size=data==null ? bytes : Math.max(data.capacity()*2,data.position()+bytes);
        var next=ByteBuffer.allocateDirect(size).order(ByteOrder.nativeOrder());
        words=next.asIntBuffer();
        floats=next.asFloatBuffer();
        shorts=next.asShortBuffer();
        if (data!=null) next.put(data.flip());
        data=next;
    }

    void begin(Scene scene,int max,int generation) {
        if (poses!=null) poses.begin(scene,generation);
        data.clear();
        maxLevel=max;
    }

    private void bytes(byte[] src,int count) {
        if (src==null) return;
        data.put(src,0,count);
        while ((data.position()&3)!=0) data.put((byte)0);
    }

    boolean add(Scene scene,TileObject obj,Model m,int angle,int x,int y,int z,boolean temp) {
        Renderable actor=temp ? ((GameObject)obj).getRenderable() : null;
        if (poses!=null && actor instanceof fq && obj instanceof fp) {
            WebGLPoses.Pose pose=poses.take((fp)obj);
            if (pose!=null) {
                if (!callbacks.drawObject(scene,obj)) return true;
                // A negative first word denotes a nine-word instance record.
                reserve(36);
                words.position(data.position()>>2);
                words.put(-pose.id).put(x).put(y).put(z).put(angle).put(obj.getX()>>10).put(obj.getY()>>10)
                    .put(Math.min(obj.getPlane(),maxLevel)).put(y-pose.modelHeight);
                data.position(words.position()<<2);
                return true;
            }
        }
        int nv=m.getVerticesCount(),nf=m.getFaceCount();
        if (nv>6500 || nf>8192) return false;
        if (!callbacks.drawObject(scene,obj) || nf==0) return true;
        return write(actor,m,angle,x,y,z,temp ? obj.getX() : x,temp ? obj.getY() : z,obj.getPlane());
    }

    private boolean write(Renderable actor,Model m,int angle,int x,int y,int z,int tileX,int tileY,int plane) {
        boolean temp=actor!=null;
        int nv=m.getVerticesCount(),nf=m.getFaceCount();
        boolean priority=temp && actor.getRenderMode()==Renderable.RENDERMODE_SORTED_NO_DEPTH;
        byte[] alphas=m.getFaceTransparencies(),bias=m.getFaceBias(),priorities=m.getFaceRenderPriorities();
        boolean sorted=priority || alphas!=null || (temp && m.getTransparency()!=0);
        if (sorted) m.calculateBoundsCylinder();
        short[] textures=m.getFaceTextures();
        byte[] mapping=textures==null ? null : m.getTextureFaces();
        int nt=mapping==null || m.getTexIndices1()==null ? 0 : Math.min(256,m.getTexIndices1().length);
        // Header and each array are aligned to a 32-bit word. See dynamic.ts.
        reserve(112+nv*12+nf*30+nt*12);
        int start=data.position();
        int flags=(priority?1:0)|(sorted?2:0)|(alphas!=null?4:0)|(bias!=null?8:0)|
            (priorities!=null?16:0)|(textures!=null?32:0)|(mapping!=null?64:0);
        words.position(data.position()>>2);
        words.put(nv).put(nf).put(nt).put(flags)
            .put(x).put(y).put(z).put(angle)
            .put(tileX>>10).put(tileY>>10)
            .put(Math.min(plane,maxLevel)).put(temp ? y-actor.getModelHeight() : y)
            .put(m.getDiameter()).put(m.getRadius()).put(m.getTransparency())
            .put(m.getOverrideHue()).put(m.getOverrideSaturation()).put(m.getOverrideLuminance()).put(m.getOverrideAmount());
        floats.position(words.position());
        floats.put(m.getVerticesX(),0,nv).put(m.getVerticesY(),0,nv).put(m.getVerticesZ(),0,nv);
        words.position(floats.position());
        words.put(m.getFaceIndices1(),0,nf).put(m.getFaceIndices2(),0,nf).put(m.getFaceIndices3(),0,nf)
            .put(m.getFaceColors1(),0,nf).put(m.getFaceColors2(),0,nf).put(m.getFaceColors3(),0,nf);
        if (nt!=0) words.put(m.getTexIndices1(),0,nt).put(m.getTexIndices2(),0,nt).put(m.getTexIndices3(),0,nt);
        data.position(words.position()<<2);
        if (textures!=null) {
            shorts.position(data.position()>>1);
            shorts.put(textures,0,nf);
            if ((nf&1)!=0) shorts.put((short)0);
            data.position(shorts.position()<<1);
        }
        bytes(mapping,nf);
        bytes(alphas,nf);
        bytes(bias,nf);
        bytes(priorities,nf);
        if (poses!=null && actor instanceof di) {
            di npc=(di)actor;
            WebGLPoses.Key key=poses.key(npc);
            if (key==null) poses.checkInterpolation(npc,m);
            else try {
                int id=poses.store(key,npc,(fq)m,data.duplicate().limit(data.position()).position(start));
                // Low byte holds the standard model flags.
                if (id!=0) words.position((start>>2)+3).put(flags | (id<<8));
            } catch(RuntimeException e) { disablePoses(e); }
        }
        return true;
    }

    // Only run before the first live packet of a frame. Never issue scene
    // draws or register alpha ranges for a speculative model.
    void warm() {
        if (poses==null) return;
        try { poses.warm(this); }
        catch (RuntimeException | LinkageError e) {
            data.clear();
            if (poses!=null) poses.reset();
            System.err.println("[desktop] Skipping WebGL warmup: "+e);
        }
    }

    boolean prepare(di actor,fq model) {
        if (model.bo>6500 || model.bm>8192 || model.bm==0) return false;
        write(actor,model,0,6400,0,6400,6400,6400,0);
        if (WebGLPoses.VERIFY) {
            data.clear();
            return poses!=null;
        }
        if (poses==null || (words.get(3)>>>8)==0) {
            data.clear();
            return false;
        }
        transfer();
        if (prime()==0) throw new IllegalStateException("WebGL warmup transfer failed");
        return true;
    }

    private void transfer() {
        if (scratch==0) scratch=glGenBuffers();
        glBindBuffer(GL_ARRAY_BUFFER,scratch);
        data.flip();
        stage(data.remaining());
        try {
            glBufferData(GL_ARRAY_BUFFER,data,GL_STREAM_DRAW);
        } finally {
            glBindBuffer(GL_ARRAY_BUFFER,0);
            data.clear();
        }
    }

    void draw(Scene scene) {
        if (data.position()==0) return;
        FrameTiming timing=FrameTiming.INSTANCE;
        long start=timing==null ? 0 : System.nanoTime();
        transfer();
        if (timing!=null) timing.transferTime=System.nanoTime()-start;
        if (submit(scene.getOverrideHue(),scene.getOverrideSaturation(),scene.getOverrideLuminance(),scene.getOverrideAmount())==0)
            throw new IllegalStateException("WebGL model transfer failed");
    }
}
