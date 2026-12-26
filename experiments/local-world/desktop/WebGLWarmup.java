import net.runelite.api.Client;

/** Revision 243 opening poses. Detached actors never enter the world view,
 * menu, scene or plugin event queue. Advance a small slice per setup frame. */
final class WebGLWarmup {
    // NPC, idle, movement, action. Interleave sequences
    // so even an immediate start gets the first frame of each enemy.
    // Cover the first two seconds at 50 client cycles per second.
    private static final int FRAMES=100;
    private static final int[][] OPENING = {
        {12817,10889,10879,-1}, {12818,10863,10864,-1},
        {12814,808,808,10861}, {12815,813,813,10861}, {12816,808,808,10861},
        {12817,10889,10889,-1}, {12818,10863,10863,-1},
        {12814,808,819,-1}, {12815,813,1205,-1}, {12816,808,819,-1}
    };
    private final di[] actors = new di[OPENING.length];
    private final int[] lengths=new int[OPENING.length];
    private int index, frame, prepared;

    private di next(Client client) {
        while (frame<FRAMES) {
            int slot=index, f=frame;
            if (++index==OPENING.length) { index=0; frame++; }
            int[] spec=OPENING[slot];

            di npc=actors[slot];
            if (npc==null) {
                var movement=(od)client.loadAnimation(spec[2]);
                var sequence=spec[3]<0 ? movement : (od)client.loadAnimation(spec[3]);
                if (!od.bo(movement,(byte)122) || !od.bo(sequence,(byte)122)) continue;
                lengths[slot]=sequence.getNumFrames();
                npc=new di(0);
                // Direct assignment avoids the injected NPC-spawn hook.
                npc.ac=(pv)client.getNpcDefinition(spec[0]);
                npc.setIdlePoseAnimation(spec[1]);
                npc.setPoseAnimation(spec[2]);
                if (spec[3]>=0) npc.setAnimation(spec[3]);
                actors[slot]=npc;
            }
            if (f>=lengths[slot]) continue;
            if (spec[3]>=0) npc.setAnimationFrame(f);
            else npc.setPoseAnimationFrame(f);
            return npc;
        }
        return null;
    }

    boolean step(Client client, WebGLModels models, WebGLPoses poses) {
        long start=System.nanoTime();
        for (int i=0;i<4;i++) {
            di actor=next(client);
            if (actor==null) {
                System.out.println("[desktop] WebGL prepared "+prepared+" opening poses");
                return true;
            }
            WebGLPoses.Key key=poses.key(actor);
            if (key!=null && !poses.contains(key)) {
                fq model=actor.xv();
                if (model!=null) {
                    actor.setModelHeight(model.getModelHeight());
                    if (models.prepare(actor,model)) prepared++;
                }
            }
            if (System.nanoTime()-start>=2_500_000L) break;
        }
        return false;
    }
}
