import java.lang.reflect.Field;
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
    private final IdentityHashMap<fp,Pending> pending=new IdentityHashMap<>();
    private static final class Pending {
        final di actor;
        final Pose pose;
        Pending(di actor,Pose pose) { this.actor=actor; this.pose=pose; }
    }
    private final Field temps;
    private Scene scene;
    private boolean enabled;
    private int verified,hits,misses,skipped,frames;
    // Keep a bounded working set of walk and idle cycles across wave resets.
    private final LinkedHashMap<Key,Pose> poses=new LinkedHashMap<>(256,.75f,true);
    private int bytes,generation,nextId;
    private WebGLWarmup warmup;
    boolean contains(Key key) { return poses.containsKey(key); }
    void reset() {
        warmup=null;
        poses.clear();
        bytes=0;
        release(0);
    }
    void warm(WebGLModels models) {
        if (enabled && warmup!=null && warmup.step(client,models,this)) warmup=null;
    }
    private static native void release(int id);

    private static final int LIMIT=96<<20;

    WebGLPoses(Client client) throws ReflectiveOperationException {
        this.client=client;
        temps=java.util.Arrays.stream(rl17.class.getDeclaredFields())
            .filter(f->f.getName().equals("ej") && f.getType()==List.class).findFirst().orElseThrow();
        temps.setAccessible(true);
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
        Key(di npc) {
            // Use the client's resolved action and secondary sequence, including
            // delayed actions, movement precedence and idle suppression.
            qr a=npc.eh(4567436), b=npc.ex(a,(byte)0);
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
        if (!enabled || npc.getId()<12810 || npc.getId()>12821 || npc.af!=null || npc.ak ||
            npc.aa!=null || npc.ai.ax()) return null;
        // In revision 243 spot graphics are separate temporary renderables.
        // They still draw normally, independent of the base NPC mesh.
        return new Key(npc);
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
        enabled=client.getAnimationInterpolationFilter()==null;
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
                if(++verified%100==0) System.out.println("[desktop] verified WebGL poses="+verified);
            }
            return 0;
        }
        Pose pose=new Pose(++nextId,npc,model,src);
        poses.put(key,pose);
        bytes+=pose.size;
        return VERIFY ? 0 : pose.id;
    }

    void zone(Scene s,int x,int z) throws IllegalAccessException {
        if (!enabled || VERIFY || s!=scene || poses.isEmpty()) return;
        List<?> list=(List<?>)temps.get(((eu)s).xd[x][z]);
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
