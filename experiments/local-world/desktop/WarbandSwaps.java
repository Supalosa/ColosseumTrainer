import net.runelite.api.Client;
import net.runelite.api.MenuEntry;
import net.runelite.api.events.PostMenuSort;
import net.runelite.client.config.ConfigManager;
import net.runelite.client.eventbus.Subscribe;
import net.runelite.client.events.ConfigChanged;

/** Handle the preset's attack rules offline, without requiring a Hub download. */
public final class WarbandSwaps {
    private final Client client;
    private final ConfigManager config;
    private volatile int first;

    WarbandSwaps(Client client, ConfigManager config) {
        this.client = client;
        this.config = config;
        refresh();
    }

    @Subscribe
    public void onConfigChanged(ConfigChanged event) {
        if ("hotkeyablemenuswaps".equals(event.getGroup()) || "hotkeyablemenuswapsplugin".equals(event.getKey()))
            refresh();
    }

    private void refresh() {
        String rules = config.getConfiguration("hotkeyablemenuswaps","customSwaps");
        first = "true".equals(config.getConfiguration("runelite","hotkeyablemenuswapsplugin"))
            ? priority(rules) : 0;
    }

    static int priority(String rules) {
        if ("attack, *warband seer*\nattack, *warband berserker*".equals(rules)) return 12816;
        if ("attack, *warband berserker*\nattack, *warband seer*".equals(rules)) return 12815;
        return 0;
    }

    private static int rank(MenuEntry entry, int first) {
        if (!"Attack".equals(entry.getOption()) || entry.isDeprioritized()) return -1;
        var npc = entry.getNpc();
        if (npc == null) return -1;
        int id = npc.getId();
        return id == first ? 2 : id == 12815 || id == 12816 ? 1 : 0;
    }

    // The final entry is the left-click option. Leave other interactions,
    // including shift-click Walk here and selected spells, in their own slots.
    static boolean reorder(MenuEntry[] entries, int first) {
        boolean changed = false;
        for (int i=entries.length-1; i>0; i--) {
            int current = rank(entries[i],first);
            if (current < 0 || current == 2) continue;
            int best = i;
            for (int j=i-1; j>=0; j--) {
                int candidate = rank(entries[j],first);
                if (candidate > current) {
                    current = candidate;
                    best = j;
                    if (current == 2) break;
                }
            }
            if (best == i) continue;
            var previous = entries[i];
            entries[i] = entries[best];
            entries[best] = previous;
            changed = true;
        }
        return changed;
    }

    @Subscribe(priority=-1)
    public void onPostMenuSort(PostMenuSort event) {
        int priority = first;
        if (priority == 0 || client.isMenuOpen()) return;
        var menu = client.getMenu();
        var entries = menu.getMenuEntries();
        if (reorder(entries,priority)) menu.setMenuEntries(entries);
    }
}
