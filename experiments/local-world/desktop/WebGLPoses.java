import java.nio.ByteBuffer;
import java.util.IdentityHashMap;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import net.runelite.api.Client;
import net.runelite.api.Scene;

/** Revision 243. Cache local-space packets, never transformed triangles or
 * plugin visibility. Multiple NPCs can use the same skeletal animation. */
final class WebGLPoses {
    static final boolean VERIFY=Boolean.getBoolean("fortis.verifyModels");
    private final Client client;
    // Optional hardware regression check. A live legacy pose must move
    // between renders of the same client cycle as fractional time advances.
    private final Sample[] samples=Boolean.getBoolean("fortis.verifyInterpolation")
        ? new Sample[]{new Sample(),new Sample(),new Sample()} : null;
    private static final class Sample {
        di actor;
        int cycle,count;
        double fraction;
        final float[] xyz=new float[3*96];
    }
    void checkInterpolation(di npc,net.runelite.api.Model model) {
        if (samples==null) return;
        int i=npc.getId()-12814;
        if (i<0 || i>=samples.length || samples[i]==null) return;
        Sample prev=samples[i];
        int cycle=client.getGameCycle(),count=model.getVerticesCount();
        boolean same=prev.actor==npc && prev.cycle==cycle && prev.count==count && ml.dv>prev.fraction;
        float[] x=model.getVerticesX(),y=model.getVerticesY(),z=model.getVerticesZ();
        for (int v=0,j=0;v<Math.min(count,prev.xyz.length/3);v++,j+=3) {
            if (same && (x[v]!=prev.xyz[j] || y[v]!=prev.xyz[j+1] || z[v]!=prev.xyz[j+2])) {
                samples[i]=null;
                System.out.println("[desktop] verified WebGL interpolation="+npc.getId());
                return;
            }
            prev.xyz[j]=x[v];
            prev.xyz[j+1]=y[v];
            prev.xyz[j+2]=z[v];
        }
        prev.actor=npc;
        prev.cycle=cycle;
        prev.count=count;
        prev.fraction=ml.dv;
    }
    private final IdentityHashMap<fp,Pending> pending=new IdentityHashMap<>();
    private static final class Pending {
        final di actor;
        final Pose pose;
        Pending(di actor,Pose pose) { this.actor=actor; this.pose=pose; }
    }
    private Scene scene;
    private int verified,hits,misses,skipped,frames;
    private final java.util.Set<Integer> verifiedActions=VERIFY ? new java.util.HashSet<>() : null;
    private final java.util.Set<Key> preparedKeys=VERIFY ? new java.util.HashSet<>() : null;
    // Keep a bounded working set of walk and idle cycles across wave resets.
    private final LinkedHashMap<Key,Pose> poses=new LinkedHashMap<>(256,.75f,true);
    private int bytes,generation,nextId;
    private WebGLWarmup warmup;
    void prepared(Key key) { if (VERIFY) preparedKeys.add(key); }
    boolean contains(Key key) { return poses.containsKey(key); }
    void reset() {
        warmup=null;
        if (VERIFY) {
            preparedKeys.clear();
            verifiedActions.clear();
        }
        poses.clear();
        bytes=0;
        release(0);
    }
    void warm(WebGLModels models) {
        if (warmup!=null && warmup.step(client,models,this)) warmup=null;
    }
    private static native void release(int id);

    private static final int LIMIT=96<<20;

    WebGLPoses(Client client) {
        this.client=client;
    }

    // eu.ug obtains this offset before dispatching both drawing and picking.
    private static final class PickingModel extends fq {
        int offset;
        @Override public int getAnimationHeightOffset() { return offset; }
    }

    static final class Pose {
        final byte[] packet; // Only retained in verification mode.
        final int id;
        final int logicalHeight,modelHeight;
        final PickingModel picking=new PickingModel();
        final int size;
        Pose(int id,di npc,fq model,ByteBuffer src) {
            this.id=id;
            // eu.ug calls client.ot with this same model AFTER drawTemp.
            // Preserve bounds and face tests even after the client overwrites
            // its shared vertex arrays for the next actor.
            int v=picking.bo=model.bo, n=picking.bm=model.bm;
            picking.cs=model.cs;
            picking.ls=Arrays.copyOf(model.ls,v);
            picking.in=Arrays.copyOf(model.in,v);
            picking.lj=Arrays.copyOf(model.lj,v);
            picking.bd=Arrays.copyOf(model.bd,n);
            picking.bb=Arrays.copyOf(model.bb,n);
            picking.br=Arrays.copyOf(model.br,n);
            picking.cm=Arrays.copyOf(model.cm,n);
            size=src.remaining()+v*12+n*16;
            packet=VERIFY ? new byte[src.remaining()] : null;
            if (VERIFY) src.get(packet);
            logicalHeight=npc.ch;
            modelHeight=npc.getModelHeight();
        }
    }

    static final class Key {
        final int id,first,frame,second,other,mode;
        Key(di npc,qr a,qr b) {
            id=npc.getId();
            first=a==null ? 0 : a.al;
            frame=a==null ? -1 : a.aj;
            second=b==null ? 0 : b.al;
            other=b==null ? -1 : b.aj;
            mode=npc.getRenderMode();
        }
        public int hashCode() {
            return (((id*31+first)*31+frame)*31+second)*31+other;
        }
        public boolean equals(Object obj) {
            if (!(obj instanceof Key)) return false;
            Key k=(Key)obj;
            return id==k.id && first==k.first && frame==k.frame && second==k.second && other==k.other && mode==k.mode;
        }
    }

    Key key(di npc) {
        // Only the trainer's unmodified colosseum enemies. Temporary tints,
        // recolours, overrides and interpolated poses require a fresh model.
        if (npc.getId()<12810 || npc.getId()>12821 || npc.af!=null || npc.ak ||
            npc.aa!=null || npc.ai.ax()) return null;
        // In revision 243 spot graphics are separate temporary renderables.
        // They still draw normally, independent of the base NPC mesh.
        // Resolve delayed actions, movement precedence and idle suppression.
        qr a=npc.eh(4567436), b=npc.ex(a,(byte)0);
        if (a==null && b==null) return null; // transient fallback sequence
        var filter=client.getAnimationInterpolationFilter();
        if (filter!=null) {
            int action=npc.getAnimation();
            if (filter.test(action==-1 ? npc.getPoseAnimation() : action)) {
                // Revision 243 od.yz masks Maya frames to 16 bits. Legacy
                // animation uses fq.ql, which adds ml.dv (fractional time)
                // even between game cycles. Always rebuild those poses.
                if ((a!=null && (a.at==null || !a.at.isMayaAnim())) ||
                    (b!=null && (b.at==null || !b.at.isMayaAnim()))) return null;
            }
        }
        return new Key(npc,a,b);
    }

    void begin(Scene s,int generation) {
        restore();
        if (scene!=s || this.generation!=generation || nextId>=0x7fff00) {
            // A shader/context replacement invalidates the browser handles.
            this.generation=generation;
            nextId=0;
            reset();
            scene=s;
            if (Boolean.getBoolean("fortis.warmPoses")) warmup=new WebGLWarmup();
        }
        // Retire only between batches. A pending draw can reference an older
        // entry until the entire scene has been submitted.
        while(bytes>LIMIT || poses.size()>1024) {
            Pose old=poses.remove(poses.keySet().iterator().next());
            bytes-=old.size;
            release(old.id);
        }
        if (FrameTiming.INSTANCE!=null && ++frames%120==0 && hits+misses+skipped>0) {
            System.out.println("[desktop] NPC poses hit="+hits+" miss="+misses+" bypass="+skipped+" cached="+poses.size()+" KiB="+(bytes>>10));
            hits=misses=skipped=0;
        }
    }

    int store(Key key,di npc,fq model,ByteBuffer src) {
        Pose old=poses.get(key);
        if (old!=null) {
            if (VERIFY) {
                // Position and zone words 4..11 are replaced on each replay.
                int start=src.position();
                if(old.packet.length!=src.remaining()) throw new IllegalStateException("WebGL pose length "+key.id);
                for(int i=0;i<old.packet.length;i++) if ((i<16 || i>=48) && old.packet[i]!=src.get(start+i))
                    throw new IllegalStateException("WebGL pose mismatch "+key.id+" byte "+i);
                if (key.first!=0 && preparedKeys.contains(key) && verifiedActions.add(npc.getAnimation()))
                    System.out.println("[desktop] verified WebGL action="+npc.getAnimation());
                if(++verified%100==0) System.out.println("[desktop] verified WebGL poses="+verified);
            }
            return 0;
        }
        Pose pose=new Pose(++nextId,npc,model,src);
        poses.put(key,pose);
        bytes+=pose.size;
        return VERIFY ? 0 : pose.id;
    }

    void zone(Scene s,int x,int z) {
        if (VERIFY || s!=scene || poses.isEmpty()) return;
        List<?> list=((eu)s).xd[x][z].ej;
        for (int i=0;i<list.size();i++) {
            fp obj=(fp)list.get(i);
            if (!(obj.ao instanceof di)) continue;
            di npc=(di)obj.ao;
            Key key=key(npc);
            Pose pose=key==null ? null : poses.get(key);
            if(key==null) skipped++;
            else if(pose==null) misses++;
            else hits++;
            if (pose!=null) {
                pending.put(obj,new Pending(npc,pose));
                pose.picking.offset=npc.getAnimationHeightOffset();
                obj.ao=pose.picking;
            }
        }
    }

    Pose take(fp obj) {
        Pending hit=pending.remove(obj);
        if (hit==null) return null;
        obj.ao=hit.actor;
        hit.actor.ch=hit.pose.logicalHeight;
        hit.actor.setModelHeight(hit.pose.modelHeight);
        return hit.pose;
    }

    void restore() {
        if (!pending.isEmpty()) {
            pending.forEach((obj,hit)->obj.ao=hit.actor);
            pending.clear();
        }
    }
}
