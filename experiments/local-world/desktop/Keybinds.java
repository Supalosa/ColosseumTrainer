import java.awt.event.KeyEvent;
import java.util.HashMap;
import java.util.Map;

/** All Settings (134), Controls. The cache's keybind grid is in row order,
 * which differs from the order of tab indices in script 986. */
final class Keybinds {
    private static final int FIRST = 195;
    private static final int[] VARBITS = {
        4675,4680,4686, // combat, prayer, settings
        4676,4682,4687, // skills, magic, emotes
        4677,4684,4683, // journal, friends, grouping
        4678,6517,4688, // inventory, account, music
        4679,4689       // equipment, logout
    };
    private static final int[] DEFAULTS = {5,3,0, 0,2,0, 0,0,0, 4,0,0, 1,0};
    private final boolean browser = Boolean.getBoolean("fortis.browser");
    private int[] keys = DEFAULTS.clone();
    private volatile Map<Integer,Integer> shortcuts = Map.of();
    private boolean consumeTyped;
    private final Map<Integer,Integer> held = new HashMap<>();
    private int dropdown = -1;
    private boolean dirty;

    private static native int[] load();
    private static native int loadKey(int index);
    private static native void saveKey(int index, int key);
    private static native void save(int[] keys);

    void open(client game, WorldSession session) {
        if (WasmFiles.ENABLED) {
            if (loadKey(0) >= 0) for (int i=0; i<keys.length; i++) keys[i] = loadKey(i);
        } else if (browser) {
            int[] saved = load();
            if (saved != null) keys = saved;
        }
        apply(game,session);
    }

    boolean show(client game) {
        var search = game.getWidget(134,11);
        var text = game.getWidget(134,12);
        if (search == null || search.isHidden() || text == null) return false;
        dropdown = -1;
        // Activate the native search field, then let its key listener
        // filter the settings and refresh the search text in one pass.
        if (text.getOnKeyListener() == null) game.runScript(search.getOnOpListener());
        Object[] input = text.getOnKeyListener().clone();
        String query = "keybind";
        game.setVarcStrValue(417,query.substring(0,query.length()-1));
        input[1] = 0;
        input[2] = (int)query.charAt(query.length()-1);
        game.runScript(input);
        return true;
    }

    void widget(int component,int child,int op) {
        int selected = dropdown;
        dropdown = -1;
        if (op != 1) return;
        if (component == 20) {
            int index = child - FIRST;
            if (index >= 0 && index < keys.length) dropdown = index;
            else if (index == keys.length) { // Restore default keybinds
                keys = DEFAULTS.clone();
                dirty = true;
            }
        } else if (component == 29 && selected >= 0 && child >= 2 && child <= 41 && child % 3 == 2) {
            // Each option's third child sends the click. Enum 1157 uses
            // 0 for None, 1..12 for F1..F12 and 13 for Escape.
            int key = (child-2)/3;
            if (key != 0) {
                for (int i=0; i<keys.length; i++) {
                    // The native grid displays the backing F key for custom shortcuts.
                    int current = keys[i];
                    if (current > 13) current = shortcuts.getOrDefault(current,0) - KeyEvent.VK_F1 + 1;
                    if (current == key) keys[i] = 0;
                }
            }
            keys[selected] = key;
            dirty = true;
        }
    }

    void flush(client game, WorldSession session) {
        if (!dirty) return;
        dirty = false;
        apply(game,session);
        if (WasmFiles.ENABLED) {
            for (int i=0; i<keys.length; i++) saveKey(i,keys[i]);
        } else if (browser) save(keys);
    }

    // Called by RuneLite's game key listener, separate from Swing text fields.
    // Pair releases with presses even if the player changes modifiers mid-key.
    void remap(KeyEvent event, boolean editing) {
        int code = event.getKeyCode();
        if (event.getID() == KeyEvent.KEY_TYPED) {
            if (consumeTyped) event.consume();
            return;
        }
        Integer target;
        if (event.getID() == KeyEvent.KEY_RELEASED) {
            target = held.remove(code);
        } else {
            consumeTyped = false;
            if (editing || event.isControlDown() || event.isAltDown() || event.isMetaDown() || event.isShiftDown()) return;
            target = shortcuts.get(code);
            if (target != null) {
                consumeTyped = true;
                held.put(code,target);
            } else if (shortcuts.containsValue(code)) {
                // The physical F key is not a second user binding.
                event.consume();
            }
        }
        if (target != null) {
            event.setKeyCode(target);
            event.setKeyChar(KeyEvent.CHAR_UNDEFINED);
        }
    }

    private void apply(client game, WorldSession session) {
        // The native grid only understands F1–F12 and Escape. Allocate spare
        // F keys for custom shortcuts, keeping the actual choices in storage.
        Map<Integer,Integer> mapping = new HashMap<>();
        boolean[] used = new boolean[14];
        for (int key : keys) if (key < used.length) used[key] = true;
        int spare = 12;
        int[] pairs = new int[VARBITS.length*2];
        for (int i=0; i<VARBITS.length; i++) {
            pairs[2*i] = VARBITS[i];
            int key = keys[i];
            if (key > 13) {
                while (spare > 0 && used[spare]) spare--;
                if (spare == 0) throw new IllegalStateException("No available F key for tab shortcut");
                mapping.put(key,KeyEvent.VK_F1 + spare - 1);
                key = spare--;
            }
            pairs[2*i+1] = key;
        }
        shortcuts = mapping;
        GameInterfaces.bits(game,session,pairs);
    }
}
