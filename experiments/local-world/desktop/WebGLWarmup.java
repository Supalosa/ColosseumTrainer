import net.runelite.api.Client;

/** Revision 243 opening poses. Detached actors never enter the world view,
 * menu, scene or plugin event queue. Advance a small slice per setup frame. */
final class WebGLWarmup {
    // NPC, idle, movement, action. Interleave sequences
    // so even an immediate start gets the first frame of each enemy.
    private static final int[][] OPENING = {
        {12817,10889,10879,-1}, {12818,10863,10864,-1},
        {12814,808,808,10861}, {12815,813,813,10861}, {12816,808,808,10861},
        {12817,10889,10889,-1}, {12818,10863,10863,-1},
        {12814,808,819,-1}, {12815,813,1205,-1}, {12816,808,819,-1},
        // Ranged attack, triple charge and triple throw. The action
        // suppresses idle movement, as on the live actor.
        {12817,10889,10889,10892}, {12818,10863,10863,10868}, {12818,10863,10863,10869}
    };
    private final di[] actors = new di[OPENING.length];
    private final int[] lengths=new int[OPENING.length];
    private final int[] frames=new int[OPENING.length];
    private int index, remaining=OPENING.length, prepared;

    private boolean load(Client client,int slot) {
        int[] spec=OPENING[slot];
        var movement=(od)client.loadAnimation(spec[2]);
        var sequence=spec[3]<0 ? movement : (od)client.loadAnimation(spec[3]);
        if (!od.bo(movement,(byte)122) || !od.bo(sequence,(byte)122)) return false;
        lengths[slot]=sequence.getNumFrames();
        di npc=new di(0);
        // Direct assignment avoids the injected NPC-spawn hook.
        npc.ac=(pv)client.getNpcDefinition(spec[0]);
        npc.setIdlePoseAnimation(spec[1]);
        npc.setPoseAnimation(spec[2]);
        if (spec[3]>=0) npc.setAnimation(spec[3]);
        actors[slot]=npc;
        return true;
    }

    boolean step(Client client, WebGLModels models, WebGLPoses poses) {
        long start=System.nanoTime();
        // Visit each slot at most once per pass. Missing animation data or
        // a pending model must not cost that sequence its first frames.
        int count=0;
        for (int i=0;i<OPENING.length && remaining>0;i++) {
            int slot=index;
            if (++index==OPENING.length) index=0;
            int frame=frames[slot];
            if (frame<0) continue;
            if (actors[slot]==null && !load(client,slot)) continue;
            di actor=actors[slot];
            if (frame<lengths[slot]) {
                if (OPENING[slot][3]>=0) actor.setAnimationFrame(frame);
                else actor.setPoseAnimationFrame(frame);
                WebGLPoses.Key key=poses.key(actor);
                if (key!=null && !poses.contains(key)) {
                    fq model=actor.xv();
                    if (model==null) continue;
                    actor.setModelHeight(model.getModelHeight());
                    if (models.prepare(actor,model)) {
                        poses.prepared(key);
                        prepared++;
                    }
                    count++;
                }
            }
            if (++frames[slot]>=lengths[slot]) {
                frames[slot]=-1;
                remaining--;
            }
            if (count>=6 || System.nanoTime()-start>=4_000_000L) break;
        }
        if (remaining>0) return false;
        System.out.println("[desktop] WebGL prepared "+prepared+" opening poses");
        return true;
    }
}
