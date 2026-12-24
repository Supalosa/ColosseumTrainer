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
        if (packet.ac != jo.bv && packet.ac != jo.cf && packet.ac != jo.df) return;
        int length = packet.al.ab * -1851950461; // writer position including opcode
        byte[] data = packet.al.ah;
        if (packet.ac == jo.bv && length == 10) {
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

    private void widget(int group, int component, int child, int item, int op) {
        if (group == 149 && component == 0 && child < 28) {
            if (op == 2 && item == 385) commands.offer("{\"eat\":" + child + "}");
            if (op == 3) commands.offer("{\"equip\":" + child + ",\"item\":" + item + "}");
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

    String command() { return commands.poll(); }
}
