import java.util.concurrent.ArrayBlockingQueue;

/** Revision 243 outbound queue. Inspect typed packets while the writer still
 * owns their buffers, before it combines unrelated messages into a write. */
final class ClientActions extends nc {
    // The minimap packet field is named "do", a Java keyword.
    private static final jx MINIMAP_CLICK;
    static {
        try {
            MINIMAP_CLICK = (jx) jx.class.getField("do").get(null);
        } catch (ReflectiveOperationException e) {
            throw new ExceptionInInitializerError(e);
        }
    }
    private final client game;
    final Keybinds keybinds = new Keybinds();
    private final ArrayBlockingQueue<String> commands = new ArrayBlockingQueue<>(64);

    ClientActions(client game) { this.game = game; }

    void install() {
        var writer = client.ar;
        // Retain any pending messages without processing them as player input.
        wa pending;
        while ((pending = writer.ao.ac()) != null) super.at(pending);
        writer.ao = this;
    }

    @Override public void at(wa node) {
        super.at(node);
        jd packet = (jd) node;
        int length = packet.aq.ak * -836564043; // writer position including opcode
        byte[] data = packet.aq.au;
        if (length == 5) {
            // OPNPC1..5 each place the NPC index differently among the
            // modifier and sub-operation bytes. Only forward Attack.
            if (packet.ac == jx.ej) npc(u16le(data,2) ^ 128, 0);
            else if (packet.ac == jx.bl) npc(u16le(data,2), 1);
            else if (packet.ac == jx.bu) npc(u16le(data,3) ^ 128, 2);
            else if (packet.ac == jx.dz) npc(u16le(data,3) ^ 128, 3);
            else if (packet.ac == jx.de) npc(u16le(data,2) ^ 128, 4);
        } else if (packet.ac == jx.an && length == 17) {
            String drag = inventoryDrag(data);
            if (drag != null) commands.offer(drag);
        } else if (packet.ac == jx.bq && length == 10) {
            widget(u16(data,1), u16(data,3), u16(data,5), u16(data,7), data[9] & 255);
        } else if ((packet.ac == jx.bz && length == 7) || (packet.ac == MINIMAP_CLICK && length == 20)) {
            int x = u16(data,2);
            int y = u16le(data,4) ^ 128;
            commands.offer("{\"target\":[" + (x-1822) + "," + (3108-y) + "]}");
        }
    }

    private static final int BLANK_OBJECT = 6512; // Script 6007 fills empty slots with this item.

    // IF_BUTTOND (revision 243). The two widget IDs use different byte
    // orders. The source item accompanies the destination slot and vice versa.
    static String inventoryDrag(byte[] data) {
        if (u16le(data,1) != 149 || u16(data,3) != 0 ||
            u16(data,7) != 0 || u16le(data,9) != 149) return null;
        int from = u16(data,13) ^ 128, to = u16(data,5) ^ 128;
        int item = u16le(data,11), other = u16le(data,15) ^ 128;
        if (from >= 28 || to >= 28 || from == to || item == BLANK_OBJECT || item == 65535) return null;
        return "{\"drag\":" + from + ",\"to\":" + to + ",\"item\":" + item +
            ",\"other\":" + (other == BLANK_OBJECT || other == 65535 ? 0 : other) + "}";
    }

    private static int u16(byte[] data, int index) {
        return (data[index] & 255) << 8 | data[index+1] & 255;
    }

    private static int u16le(byte[] data, int index) {
        return (data[index+1] & 255) << 8 | data[index] & 255;
    }

    private void npc(int index, int option) {
        var npc = game.getTopLevelWorldView().npcs().byIndex(index);
        var definition = npc == null ? null : npc.getTransformedComposition();
        if (definition == null) return;
        var ops = definition.getOps();
        if (ops != null && "Attack".equalsIgnoreCase(ops.getOp(option)))
            commands.offer("{\"attack\":" + index + "}");
    }

    private GameInterfaces.Layout layout = GameInterfaces.Layout.FIXED_MODE;
    void initialLayout(GameInterfaces.Layout choice) { layout = choice; }
    GameInterfaces.Layout layout() { return layout; }
    private boolean xpDrops = true;
    boolean xpDrops() { return xpDrops; }
    private boolean settingsOpen;
    void openSettings() { settingsOpen = true; }
    boolean settingsOpen() { return settingsOpen; }

    private void widget(int group, int component, int child, int item, int op) {
        if (group == 160 && component == 6 && op == 1) xpDrops = !xpDrops;
        if (group == 134 && settingsOpen) keybinds.widget(component,child,op);
        if (group == 116 && component == 40 && op == 1 && child >= 1 && child <= 3)
            layout = GameInterfaces.Layout.values()[child-1];
        else if (group == 116 && component == 32 && op == 1) settingsOpen = true;
        else if (group == 134 && component == 4 && (op == 1 || op == 2)) settingsOpen = false;
        else if (group == 149 && component == 0 && child < 28) {
            if (op == 2) commands.offer("{\"eat\":" + child + ",\"item\":" + item + "}");
            if (op == 3) commands.offer("{\"equip\":" + child + ",\"item\":" + item + "}");
        } else if (op == 1 && group == 160 && component == 20) {
            commands.offer("{\"quick\":true}");
        } else if (op == 1 && ((group == 160 && component == 36) || (group == 593 && component == 41))) {
            commands.offer("{\"special\":true}");
        } else if (op == 1 && group == 160 && component == 28) {
            commands.offer("{\"run\":true}");
        } else if (op == 1 && group == 541 && component >= 9 && component <= 37) {
            commands.offer("{\"prayer\":" + component + "}");
        } else if (op == 1 && group == 387 && component >= 15 && component <= 25) {
            // Static worn-item buttons send no item ID. Include the last
            // server-confirmed item so the worker can reject stale clicks.
            int slot = EQUIPMENT_SLOTS[component-15];
            var gear = game.getItemContainer(94);
            var worn = gear == null ? null : gear.getItem(slot);
            if (worn != null && worn.getId() > 0)
                commands.offer("{\"unequip\":" + slot + ",\"item\":" + worn.getId() + "}");
        }
    }

    private static final int[] EQUIPMENT_SLOTS = {0,1,2,3,4,5,7,9,10,12,13};

    void wave(int number, boolean south, boolean aggressive, boolean setup) {
        commands.offer("{\"wave\":" + number + ",\"south\":" + south +
            ",\"aggressive\":" + aggressive + ",\"setup\":" + setup + "}");
    }

    String command() { return commands.poll(); }
}
