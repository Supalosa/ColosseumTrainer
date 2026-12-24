import java.util.HashSet;
import java.util.Set;
import net.runelite.api.Client;

/** Queue the models and movement sequences needed when the wave spawns. */
final class WavePreload {
    // Trainer NPC definitions in src/assets.ts, excluding the separate Sol fight.
    private static final int[] TYPES = {12810,12811,12812,12814,12815,12816,12817,12818,12819};
    // The idle/walk pairs shared by those nine definitions in the local cache.
    private static final int[] POSES = {808,819, 813,1205, 10840,10842, 10863,10864,
        10889,10879, 10902,10881,
        10868,10869, 10329,10327,10328};
    private final Set<Integer> pending = new HashSet<>();
    private final Set<Integer> poses = new HashSet<>();
    private boolean queued;

    // Client thread only. A cold archive request returns null while JS5 fetches it.
    boolean ready(Client game) {
        if (!queued) {
            for (int type : TYPES) {
                int[] models = game.getNpcDefinition(type).getModels();
                if (models != null)
                    for (int id : models) if (id >= 0) pending.add(id);
            }
            // Manticore charge graphics 2681, 2683, 2685 in cache 2671.
            pending.add(51215);
            pending.add(51221);
            pending.add(51213);
            for (int id : POSES) poses.add(id);
            queued = true;
        }
        var models = game.getIndex(7);
        pending.removeIf(id -> models.loadData(id,0) != null);
        // RuneLite loadAnimation only resolves the definition. Revision 241's
        // sequence readiness check also queues its frames and skeleton. The
        // client can otherwise suppress an NPC while its first pose loads.
        poses.removeIf(id -> ((oh) game.loadAnimation(id)).er(-1091763943));
        return pending.isEmpty() && poses.isEmpty();
    }
}
