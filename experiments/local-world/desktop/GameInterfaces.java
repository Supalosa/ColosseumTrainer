import java.nio.ByteBuffer;

/** Local interface layouts for the supplied 243 client and 2807 cache. */
final class GameInterfaces {
    private static final int FIXED = 548;

    // IF_MOVESUB destinations in the layout trace. The fourteen side panels
    // occupy consecutive components in each of the three root interfaces.
    enum Layout {
        FIXED_MODE(548,11,25,81,43,10),
        CLASSIC(161,96,33,76,18,8),
        MODERN(164,93,33,73,18,8);

        final int root, chat, orbs, firstTab, floater, hud;
        Layout(int root,int chat,int orbs,int firstTab,int floater,int hud) {
            this.root=root;
            this.chat=chat;
            this.orbs=orbs;
            this.firstTab=firstTab;
            this.floater=floater;
            this.hud=hud;
        }

        int parent(int group,int component) {
            if (group != FIXED) return group << 16 | component;
            int child = component == 11 ? chat : component == 25 ? orbs : firstTab + component - 81;
            return root << 16 | child;
        }

        int xpParent() {
            return root << 16 | (this == FIXED_MODE ? 34 : 9);
        }

        void openRoot(WorldSession session) {
            session.deliver(jo.eo,new byte[]{(byte)(root+128),(byte)(root >> 8)});
        }

        void apply(client game, WorldSession session, Layout previous, boolean settings) {
            boolean resize = root != FIXED;
            // Script 3998 drives canvas resizing and WINDOW_STATUS. The two
            // resizable layouts differ only in stone arrangement and root.
            // RUNCLIENTSCRIPT is the server event that owns WINDOW_STATUS.
            if (game.isResized() != resize) {
                session.deliver(jo.dy,ByteBuffer.allocate(10).put((byte)'i').put((byte)0)
                    .putInt(resize ? 1 : 0).putInt(3998).array());
            }
            bits(game,session,4607,this == MODERN ? 1 : 0);
            if (previous != null) {
                // IF_OPENTOP then IF_MOVESUB. Opening duplicate groups and
                // closing their old parents would discard the live children.
                openRoot(session);
                for (int[] row : LAYOUT) {
                    if (row[0] == FIXED)
                        move(session,previous.parent(row[0],row[1]),parent(row[0],row[1]));
                }
                if (session.xpDrops()) move(session,previous.xpParent(),xpParent());
                if (settings) move(session,previous.root << 16 | previous.floater,root << 16 | floater);
            }
            sync(game,session,this,settings);
        }

        private static void move(WorldSession session,int from,int to) {
            session.deliver(jo.cf,ByteBuffer.allocate(8)
                .putInt(from).putInt(to).array());
        }
    }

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

    // Include all switchable layouts, even when the current root is fixed.
    static boolean available(int group) {
        for (Layout layout : Layout.values()) if (layout.root == group) return true;
        for (int[] row : LAYOUT) if (row[2] == group) return true;
        return group == 122 || group == 134 || group == 303; // XP, settings, health bar
    }

    // VARP_LARGE uses a little-endian, add-128 ID and a middle-endian value.
    private static void varp(WorldSession session, int id, int value) {
        session.deliver(jo.dp, new byte[] {
            (byte)(id + 128), (byte)(id >> 8),
            (byte)(value >> 16), (byte)(value >> 24), (byte)value, (byte)(value >> 8)
        });
    }

    static void changedVarp(client game, WorldSession session, int id, int value) {
        if (game.getServerVarpValue(id) != value) varp(session,id,value);
    }

    // Several timers share a varp. Compose all fields before notifying scripts.
    static void bits(client game, WorldSession session, int... pairs) {
        int[] values = null;
        for (int i=0; i<pairs.length; i+=2) {
            if (game.getServerVarbitValue(pairs[i]) == pairs[i+1]) continue;
            if (values == null) values = game.getServerVarps().clone();
            game.setVarbitValue(values,pairs[i],pairs[i+1]);
        }
        if (values == null) return;
        for (int i=0; i<pairs.length; i+=2) {
            int id = game.getVarbit(pairs[i]).getIndex();
            changedVarp(game,session,id,values[id]);
        }
    }

    static void weaponChanged(client game, WorldSession session, int item) {
        // Weapon type selects the native combat tab and RuneLite's style
        // table (enum 3908). The style index is a separate server varp.
        int type;
        switch (item) {
            case 27275: type = 29; break; // Tumeken's shadow
            case 27610:                   // Venator bow
            case 20997: type = 3; break;  // Twisted bow
            case 13652: type = 4; break;  // Dragon claws
            case 22325: type = 14; break; // Scythe of Vitur
            case 23995: type = 9; break;  // Blade of Saeldor
            default: type = 0;            // Unarmed
        }
        int[] values = game.getServerVarps().clone();
        game.setVarbitValue(values, 357, type);
        int id = game.getVarbit(357).getIndex();
        varp(session, id, values[id]);
        // SDK defaults: Longrange for the powered staff, Rapid for bows,
        // aggressive slash for the melee loadout.
        varp(session, 43, type == 29 ? 3 : 1);
    }

    static void open(client game, WorldSession session) {
        if (!game.isClientThread()) throw new IllegalStateException("Open interfaces on client thread");
        // Encode the initial flags on a copy of the server values. Only the
        // client's packet handlers should update its live varp arrays.
        int[] initial = game.getServerVarps().clone();
        game.setVarbitValue(initial, 8119, 1); // The local player has a display name.
        int nameVarp = game.getVarbit(8119).getIndex();
        varp(session, nameVarp, initial[nameVarp]);
        // XP display preferences from the run, including drop speed and colour.
        varp(session,1227,0xffc80038);
        bits(game,session,4702,1,4696,session.groupXp ? 1 : 0);
        session.initializeKeybinds();
        varp(session, 1306, 2); // Left-click Attack, including higher-level NPCs.
        varp(session, 172, 1); // The SDK player starts with auto-retaliate off.
        varp(session, 300, 1000);
        // Supply the run's effects levels to both versions of the settings
        // scripts. Leave the music channel at its local default.
        varp(session,3796,64);
        varp(session,169,60);
        varp(session,872,52);
        bits(game,session,20038,95,20042,60,20044,52);
        // Knight Waves completion enables the upgraded Piety slot. Zeal uses
        // the same quick-prayer bit but has a separate unlock and active varbit.
        bits(game,session,5451,1,5452,1,3909,8,16578,1,4102,(1<<13)|(1<<26));
        session.layout().apply(game,session,null,false);
    }

    // Captured resizable floater 161:18 maps to 548:43 in fixed mode.
    // Reuse IF_RESYNC so unchanged tabs retain their script state.
    static void sync(client game, WorldSession session, Layout layout, boolean settings) {
        int count = LAYOUT.length + (settings ? 1 : 0) + (session.xpDrops() ? 1 : 0);

        // IF_RESYNC. The root and interface count precede each packed parent
        // component, group and type. Type 1 is a persistent, non-modal overlay.
        ByteBuffer packet = ByteBuffer.allocate(4 + count * 7 + 32 + (settings ? 64 : 0));
        packet.putShort((short) layout.root).putShort((short) count);
        for (int[] row : LAYOUT) {
            packet.putInt(layout.parent(row[0],row[1])).putShort((short) row[2]).put((byte) 1);
        }
        if (session.xpDrops())
            packet.putInt(layout.xpParent()).putShort((short)122).put((byte)1);
        if (settings) {
            packet.putInt(layout.root << 16 | layout.floater).putShort((short)134).put((byte)1);
            // Categories, settings, dropdown options and sliders.
            for (int[] range : new int[][]{{24,9,0},{20,541,0x800000},{29,41,0},{22,104,0x800000}}) {
                packet.putInt(134 << 16 | range[0]).putShort((short)0).putShort((short)range[1])
                      .putInt(range[2]).putInt(1);
            }
        }
        // IF_BUTTONX op 1 is enabled only for the three layout choices.
        packet.putInt(116 << 16 | 40).putShort((short)1).putShort((short)3).putInt(0).putInt(1);
        // Script 6007 uses operations 2 (Eat) and 3 (Wear/Wield). The first
        // mask enables menu options, the second permits their IF_BUTTON
        // packets. The latter indexes operations starting at bit zero.
        // Each slot drags within its parent (depth 1) and accepts drops.
        int inventoryDrag = (1 << 17) | (1 << 20);
        packet.putInt(149 << 16).putShort((short) 0).putShort((short) 27)
              .putInt(inventoryDrag | (1 << 2) | (1 << 3)).putInt((1 << 1) | (1 << 2));
        session.deliver(jo.ek, packet.array());
        if (game.getTopLevelInterfaceId() != layout.root)
            throw new IllegalStateException("Failed to open layout " + layout);
    }
}
