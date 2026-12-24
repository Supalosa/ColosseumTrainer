import java.nio.ByteBuffer;

/** The local world's fixed-mode layout for the supplied 241 client and 2671 cache. */
final class GameInterfaces {
    private static final int FIXED = 548;

    // Each row attaches one interface group to a component of its parent.
    // The client's own onLoad and onSubChange scripts populate and switch tabs.
    private static final int[][] LAYOUT = {
        {FIXED, 11, 162}, // chatbox
        {FIXED, 25, 160}, // minimap orbs
        {FIXED, 81, 593}, // combat
        {FIXED, 82, 320}, // skills
        {FIXED, 83, 629}, // journal
        {629,   43, 399}, // quest list
        {FIXED, 84, 149}, // inventory
        {FIXED, 85, 387}, // equipment
        {FIXED, 86, 541}, // prayer
        {FIXED, 87, 218}, // spellbook
        {FIXED, 88, 707}, // grouping
        {707,    7,   7}, // friends chat
        {FIXED, 89, 109}, // account
        {FIXED, 90, 429}, // friends
        {FIXED, 91, 182}, // logout
        {FIXED, 92, 116}, // settings
        {FIXED, 93, 216}, // emotes
        {FIXED, 94, 239}, // music
    };

    private GameInterfaces() {}

    // VARP_LARGE uses a little-endian, add-128 ID and a middle-endian value.
    private static void varp(WorldSession session, int id, int value) {
        session.deliver(jc.bn, new byte[] {
            (byte)(id + 128), (byte)(id >> 8),
            (byte)(value >> 16), (byte)(value >> 24), (byte)value, (byte)(value >> 8)
        });
    }

    static void weaponChanged(client game, WorldSession session, int item) {
        // Combat tab layout for the worker's loadout. Slot 1 is the SDK's
        // aggressive slash style on melee weapons and rapid for the bow.
        int type;
        switch (item) {
            case 22325: type = 14; break; // Scythe of vitur
            case 20997: type = 3; break;  // Twisted bow
            case 23995: type = 9; break;  // Blade of saeldor
            default: type = 0;            // Unarmed
        }
        int[] values = game.getServerVarps().clone();
        game.setVarbitValue(values, 357, type);
        int id = game.getVarbit(357).getIndex();
        varp(session, id, values[id]);
    }

    static void open(client game, WorldSession session) {
        if (!game.isClientThread()) throw new IllegalStateException("Open interfaces on client thread");
        // Encode the initial flags on a copy of the server values. Only the
        // client's packet handlers should update its live varp arrays.
        int[] initial = game.getServerVarps().clone();
        game.setVarbitValue(initial, 8119, 1); // The local player has a display name.
        int nameVarp = game.getVarbit(8119).getIndex();
        varp(session, nameVarp, initial[nameVarp]);
        varp(session, 43, 1); // Chop, the SDK's default aggressive slash style.
        varp(session, 300, 1000); // Full special attack energy, in tenths of a percent.

        // IF_RESYNC. The root and interface count precede each packed parent
        // component, group and type. Type 1 is a persistent, non-modal overlay.
        ByteBuffer packet = ByteBuffer.allocate(4 + LAYOUT.length * 7 + 16);
        packet.putShort((short) FIXED).putShort((short) LAYOUT.length);
        for (int[] row : LAYOUT) {
            packet.putInt(row[0] << 16 | row[1]).putShort((short) row[2]).put((byte) 1);
        }
        // Script 6007 uses operations 2 (Eat) and 3 (Wear/Wield). The first
        // mask enables menu options, the second permits their IF_BUTTON
        // packets. The latter indexes operations starting at bit zero.
        packet.putInt(149 << 16).putShort((short) 0).putShort((short) 27)
              .putInt((1 << 2) | (1 << 3)).putInt((1 << 1) | (1 << 2));
        session.deliver(jc.es, packet.array());
        if (game.getTopLevelInterfaceId() != FIXED)
            throw new IllegalStateException("Failed to open fixed-mode interfaces");
    }
}
