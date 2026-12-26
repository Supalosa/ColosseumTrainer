import java.util.HashSet;
import java.util.Set;
import net.runelite.api.Client;

/** Queue the models and movement sequences needed when the wave spawns. */
final class WavePreload {
    // Trainer NPC definitions in src/assets.ts.
    private static final int[] TYPES = {12810,12811,12812,12814,12815,12816,12817,12818,12819,12821,12826};
    // Movement, entrance and attack sequences used by the wave actors.
    private static final int[] POSES = {808,819, 813,1205, 10840,10842, 10863,10864,
        10889,10879, 10902,10881,
        7508,10799,10812,10817,10830,10831,10832,10907,10908,10874,10878,10877,10883,10884,10885,10886,10887,10888,
        10861,10862,10845,10868,10869, 10329,10327,10328};
    private final Set<Integer> pending = new HashSet<>();
    private final Set<Integer> poses = new HashSet<>();
    private boolean queued;
    private static native int group(int index);
    private final Set<Integer> combat = new HashSet<>();
    private int polls;

    private boolean loaded(Client game, int id) {
        // Revision 243 tryLoadGroup. Keep the compressed group in the
        // client archive until its normal consumer asks for a file.
        var archive = (vs) game.getIndex(id >>> 16);
        return archive == null || archive.dq(id & 65535);
    }

    // Client thread only. A cold archive request returns null while JS5 fetches it.
    boolean ready(Client game) {
        if (!queued) {
            for (int type : TYPES) {
                int[] models = game.getNpcDefinition(type).getModels();
                if (models != null)
                    for (int id : models) if (id >= 0) pending.add(id);
            }
            // Inner arena guards and crystals.
            pending.add(50963);
            pending.add(50964);
            pending.add(51240); // Molten Sand
            pending.add(51243);
            pending.add(52613); // spear and shield dust
            pending.add(51244); // triple attack
            pending.add(51245); // crystal beams
            // Manticore charge graphics 2681, 2683, 2685 in cache 2807.
            pending.add(51215);
            pending.add(51221);
            pending.add(51213);
            for (int id : POSES) poses.add(id);
            if (Boolean.getBoolean("fortis.browser")) {
                for (int i=0;;i++) {
                    int id=group(i);
                    if (id<0) break;
                    combat.add(id);
                }
            }
            queued = true;
        }
        var models = game.getIndex(7);
        pending.removeIf(id -> models.loadData(id,0) != null);
        // RuneLite loadAnimation only resolves the definition. Revision 243's
        // sequence readiness check also queues its frames and skeleton. The
        // client can otherwise suppress an NPC while its first pose loads.
        poses.removeIf(id -> od.bo((od) game.loadAnimation(id),(byte)122));
        if (!combat.isEmpty()) {
            combat.removeIf(id -> loaded(game,id));
            if (!combat.isEmpty() && ++polls >= 250) {
                System.err.println("[desktop] Loading remaining combat groups on demand: "+combat);
                combat.clear();
            }
        }
        return pending.isEmpty() && poses.isEmpty() && combat.isEmpty();
    }
}
