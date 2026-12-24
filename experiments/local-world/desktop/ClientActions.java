import java.util.concurrent.ArrayBlockingQueue;

/** Revision 241 outbound queue. Inspect typed packets while the writer still
 * owns their buffers, before it combines unrelated messages into a write. */
final class ClientActions extends ni {
    private final client game;
    private final ArrayBlockingQueue<String> commands = new ArrayBlockingQueue<>(64);

    ClientActions(client game) { this.game = game; }

    void install(co writer) {
        // Retain any pending messages without processing them as player input.
        vw pending;
        while ((pending = writer.an.ac()) != null) super.aq(pending);
        writer.an = this;
    }

    @Override public void aq(vw node) {
        super.aq(node);
        js packet = (js) node;
        int length = packet.al.ab * -1851950461; // writer position including opcode
        byte[] data = packet.al.ah;
        if (length == 5) {
            // OPNPC1..5 each place the NPC index differently among the
            // modifier and sub-operation bytes. Only forward Attack.
            if (packet.ac == jo.dh) npc(u16le(data,2) ^ 128, 0);
            else if (packet.ac == jo.bu) npc(u16le(data,3) ^ 128, 1);
            else if (packet.ac == jo.ds) npc(u16le(data,1), 2);
            else if (packet.ac == jo.bw) npc(u16le(data,3), 3);
            else if (packet.ac == jo.co) npc(u16(data,1) ^ 128, 4);
        } else if (packet.ac == jo.bv && length == 10) {
            // IF_BUTTON: packed component, dynamic child, item and operation.
            widget(u16(data,1), u16(data,3), u16(data,5), u16(data,7), data[9] & 255);
        } else if ((packet.ac == jo.cf && length == 7) || (packet.ac == jo.df && length == 20)) {
            // MOVE_GAMECLICK and MOVE_MINIMAPCLICK share a length prefix,
            // modifier and two big-endian coordinates with low byte +128.
            int y = u16(data,3) ^ 128;
            int x = u16(data,5) ^ 128;
            commands.offer("{\"target\":[" + (x-1822) + "," + (3108-y) + "]}");
        }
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
    GameInterfaces.Layout layout() { return layout; }
    private boolean settingsOpen;
    boolean settingsOpen() { return settingsOpen; }

    private void widget(int group, int component, int child, int item, int op) {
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
