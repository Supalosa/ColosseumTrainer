import java.util.HashSet;
import java.util.Set;
import net.runelite.api.Client;

/** Request inventory models from local JS5 as soon as the loadout arrives.
 * Worn equipment uses different models from the player's visible armour. */
final class GearPreload {
    private final Set<Integer> seen = new HashSet<>();
    private final Set<Integer> pending = new HashSet<>();

    // The opening tick is already queued at the title screen. Read its
    // UPDATE_INV_FULL bodies early so these requests overlap map loading.
    void request(Client game, byte[] frame, int start) {
        int count = (frame[start+6]&255)*256 + (frame[start+7]&255);
        for (int i=0; i<count; i++) {
            int slot = start+8+3*i;
            int id = (frame[slot]&255) + (frame[slot+1]&255)*256 - 1;
            add(game,id);
        }
    }

    void observe(Client game, int container) {
        for (var item : game.getItemContainer(container).getItems()) add(game,item.getId());
    }

    private void add(Client game,int id) {
        if (id <= 0 || !seen.add(id)) return;
        int model = game.getItemDefinition(id).getInventoryModel();
        if (model >= 0) pending.add(model);
    }

    void poll(Client game) {
        if (pending.isEmpty()) return;
        var models = game.getIndex(7);
        pending.removeIf(id -> models.loadData(id,0) != null);
    }

    int remaining() { return pending.size(); }
}
