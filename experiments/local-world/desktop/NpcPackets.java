import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.LinkedHashMap;
import java.util.Map;

/** Converts a trainer snapshot into revision 243's wide-view NPC_INFO updates. */
final class NpcPackets {
    static final int RECORD_SIZE = 30;
    private static final int MANTICORE = 12818;
    // Match the three observed projectile launch heights.
    private static final int ORB_HEIGHT = 300, ORB_STEP = 100;
    private static final int NONE = 65535;
    private static final int ANIMATION = 2, FACE_ACTOR = 8, HITS = 1 << 16, HEALTH = 1 << 24;
    private Map<Integer, Npc> visible = new LinkedHashMap<>();

    private static final class Npc {
        final int index, type, x, y, animation, hp, maxHp;
        final int[] hits = new int[4];
        int hitCount, heal;

        final boolean facing;
        final int[] orbs = new int[3];
        int[] previousOrbs;

        Npc(ByteBuffer frame) {
            index = frame.getChar();
            type = frame.getChar();
            x = frame.getChar();
            y = frame.getChar();
            animation = frame.getChar();
            hp = frame.getChar();
            maxHp = frame.getChar();
            for (int i=0; i<hits.length; i++) {
                hits[i] = frame.getChar();
                if (hits[i] != NONE) hitCount++;
            }
            facing = frame.getChar() != 0;
            for (int i=0; i<orbs.length; i++) orbs[i] = frame.getChar();
        }
    }

    void update(WorldSession session, client game, byte[] frame, int offset, int count) {
        if (count == 0 && visible.isEmpty()) return;
        if (count < 0 || count > 255) throw new IllegalArgumentException("Too many local NPCs");
        ByteBuffer input = ByteBuffer.wrap(frame, offset, count * RECORD_SIZE);
        var added = new LinkedHashMap<Integer, Npc>();
        for (int i = 0; i < count; i++) {
            Npc npc = new Npc(input);
            // The SDK clears the fired slot on the launch tick. Keep just
            // the prior charge array for this actor's outgoing projectiles.
            Npc previous = visible.get(npc.index);
            if (npc.type == MANTICORE && previous != null && previous.type == MANTICORE)
                npc.previousOrbs = previous.orbs;
            if (npc.index == NONE || added.put(npc.index, npc) != null)
                throw new IllegalArgumentException("Invalid NPC slot " + npc.index);
        }

        var bits = new Bits();
        var blocks = new ByteArrayOutputStream();
        var next = new LinkedHashMap<Integer, Npc>();
        // Retained NPCs must follow the previous packet's order, even when
        // the trainer has reordered the snapshot. Spawns follow survivors.
        bits.put(8, visible.size());
        for (Npc previous : visible.values()) {
            Npc npc = added.get(previous.index);
            if (npc == null || previous.type != npc.type ||
                    Math.max(Math.abs(npc.x - previous.x), Math.abs(npc.y - previous.y)) > 2) {
                bits.put(3, 7); // remove (a teleport re-adds the slot below)
                continue;
            }
            added.remove(npc.index);
            next.put(npc.index, npc);
            boolean update = writeBlock(blocks, npc, previous);
            int dx = npc.x - previous.x, dy = npc.y - previous.y;
            if (dx == 0 && dy == 0) {
                if (update) bits.put(3, 4); // update block only
                else bits.put(1, 0);
                continue;
            }
            int sx = Integer.signum(dx), sy = Integer.signum(dy);
            if (Math.abs(dx) == 2 || Math.abs(dy) == 2) {
                bits.put(4, 13); // two run steps
                bits.put(3, direction(sx, sy));
                bits.put(3, direction(dx - sx, dy - sy));
            } else {
                if (npc.type == 12826) bits.put(4, 12); // Solar Flare crawls two ticks per tile
                else bits.put(3, 5); // one walk step
                bits.put(3, direction(sx, sy));
            }
            bits.put(1, update ? 1 : 0);
        }

        if (!added.isEmpty()) {
            // The wide form uses signed 8-bit offsets from a server-supplied
            // scene origin. The entire 104x104 scene fits from (0,0).
            session.deliver(jo.cx, new byte[]{0, 0});
            var view = game.getTopLevelWorldView();
            var player = game.getLocalPlayer().getWorldLocation();
            for (Npc npc : added.values()) {
                int x = npc.x - view.getBaseX(), y = npc.y - view.getBaseY();
                if (x < 0 || y < 0 || x >= view.getSizeX() || y >= view.getSizeY())
                    throw new IllegalArgumentException("NPC outside local scene: " + npc.x + "," + npc.y);
                next.put(npc.index, npc);
                bits.put(16, npc.index);
                bits.put(2, 2); // 17-bit NPC definition
                bits.put(17, npc.type);
                bits.put(1, 1); // reset movement queue
                bits.put(1, writeBlock(blocks, npc, null) ? 1 : 0);
                int size = game.getNpcDefinition(npc.type).getSize();
                // Compare doubled tile centres so even-sized NPCs face correctly.
                int dx = 2*(player.getX()-npc.x) - size + 1;
                int dy = 2*(player.getY()-npc.y) - size + 1;
                bits.put(3, direction(Integer.signum(dx), Integer.signum(dy)));
                bits.put(8, x);
                bits.put(1, 0); // no extra spawn data
                bits.put(8, y);
            }
        }
        if (blocks.size() > 0) bits.put(16, NONE);
        session.deliver(jo.fe, bits.finish(blocks));
        // Apply the cast and charge effects after NPC_INFO has created the actors.
        for (Npc npc : next.values()) {
            var actor = game.getTopLevelWorldView().npcs().byIndex(npc.index);
            if (actor == null) continue;
            // Revision 243 SOUND_AREA, one per damaged actor, including
            // lethal hits. A Scythe swing can have several hits on one NPC.
            int sound = hitSound(npc.type, npc.hits);
            if (sound != 0) {
                var view = game.getTopLevelWorldView();
                game.playSoundEffect(sound,npc.x-view.getBaseX(),npc.y-view.getBaseY(),10,0);
            }
            // NPC_INFO cast graphics. Delays and heights are client cycles and model units.
            if (npc.type == 12821 && (npc.animation == 10886 || npc.animation == 10887))
                actor.createSpotAnim(0,npc.animation == 10886 ? 2667 : 2668,0,0);
            if (npc.animation == 10859) actor.createSpotAnim(0,1458,92,0);
            if (npc.animation == 10893) actor.createSpotAnim(0,2676,0,60);
            if (npc.heal > 0) actor.createSpotAnim(4,444,128,0);
            if (npc.type != MANTICORE) continue;
            for (int slot=0; slot<npc.orbs.length; slot++) {
                int id = npc.orbs[slot];
                var current = actor.getSpotAnims().get(slot);
                if ((current == null ? NONE : current.getId()) == id) continue;
                int height = orbHeight(slot);
                var graphic = ByteBuffer.allocate(9);
                graphic.putShort(Short.reverseBytes((short)(npc.index ^ 128))).putInt(height << 16)
                    .putShort((short)id).put((byte)(128-slot));
                session.deliver(jo.et,graphic.array());
            }
        }
        visible = next;
    }

    static int orbHeight(int slot) {
        return ORB_HEIGHT + ORB_STEP*slot;
    }

    int launchSlot(int index, int graphic) {
        Npc npc = visible.get(index);
        return orbSlot(npc == null ? null : npc.previousOrbs, graphic);
    }

    static int orbSlot(int[] charges, int graphic) {
        if (charges != null) {
            for (int slot=0; slot<charges.length; slot++)
                if (charges[slot] == graphic) return slot;
        }
        // A session joining mid-volley can lack the prior charge snapshot.
        return 0;
    }

    static int hitSound(int type, int[] hits) {
        for (int hit : hits) {
            if (hit == NONE || hit <= 0) continue;
            switch (type) {
                case 12810: case 12811: case 12814: case 12815: case 12816: return 641;
                case 12817: return 8225;
                case 12818: return 728;
                default: return 0;
            }
        }
        return 0;
    }

    // Each charge sequence lasts 20 frames (60 client cycles), shorter
    // than the telegraph. Loop until the worker clears that specific slot.
    void maintainCharges(client game) {
        for (Npc npc : visible.values()) {
            if (npc.type != MANTICORE) continue;
            var actor = game.getTopLevelWorldView().npcs().byIndex(npc.index);
            if (actor == null) continue;
            for (int slot=0; slot<npc.orbs.length; slot++) {
                if (npc.orbs[slot] == NONE) continue;
                var graphic = actor.getSpotAnims().get(slot);
                if (graphic != null && graphic.getId() == npc.orbs[slot] && graphic.getFrame() >= 19)
                    graphic.setFrame(0);
            }
        }
    }

    // NW, N, NE, W, E, SW, S, SE
    private static int direction(int dx, int dy) {
        if (dy > 0) return 1 + dx;
        if (dy < 0) return 6 + dx;
        return dx < 0 ? 3 : 4;
    }

    private static boolean writeBlock(ByteArrayOutputStream out, Npc npc, Npc previous) {
        if (previous != null && npc.hp == npc.maxHp) {
            // The Minotaur can restore damage taken on this very tick.
            npc.heal = npc.hp - previous.hp;
            for (int i=0; i<npc.hitCount; i++) npc.heal += npc.hits[i];
        }
        int mask = npc.facing != (previous != null && previous.facing) ? FACE_ACTOR : 0;
        if (npc.animation != NONE) mask |= ANIMATION;
        if (npc.hitCount > 0 || npc.heal > 0) mask |= HITS;
        if (npc.maxHp > 0 && (npc.hitCount > 0 || npc.hp != (previous == null ? npc.maxHp : previous.hp)))
            mask |= HEALTH;
        if (mask == 0) return false;
        // Bits 2, 13 and 21 each signal one more mask byte.
        if (mask >= 1 << 24) mask |= 1 << 21;
        if (mask >= 1 << 16) mask |= 1 << 13;
        if (mask >= 1 << 8) mask |= 1 << 2;
        for (int m = mask; m != 0; m >>>= 8) out.write(m);
        if ((mask & FACE_ACTOR) != 0 && !npc.facing) {
            out.write(128+24); // target kind 3 (clear), no actor payload
        } else if ((mask & FACE_ACTOR) != 0) {
            out.write(128); // persistent actor target
            out.write(2); // player
            out.write(0);
            out.write(1); // Trainer's local slot
            out.write(0); // top-level world
        }
        if ((mask & ANIMATION) != 0) {
            out.write(npc.animation ^ 128);
            out.write(npc.animation >>> 8);
            out.write(0); // no delay
        }
        if ((mask & HITS) != 0) {
            int count = npc.hitCount + (npc.heal > 0 ? 1 : 0);
            out.write(count);
            for (int i=0; i<count; i++) {
                boolean healing = i == npc.hitCount;
                int hit = healing ? npc.heal : npc.hits[i];
                out.write(healing ? 6 : hit == 0 ? 12 : 16);
                if (hit >= 128) out.write(128 | (hit >>> 8));
                out.write(hit);
                out.write(0);
                out.write(4);
            }
        }
        if ((mask & HEALTH) != 0) {
            out.write(1); // one standard health bar
            out.write(0); // definition
            out.write(0); // instant change
            out.write(0); // no delay
            int ratio = Math.min(30, (npc.hp * 30 + npc.maxHp - 1) / npc.maxHp);
            out.write(ratio);
        }
        return true;
    }

    private static final class Bits {
        private final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        private int pending, length;

        void put(int width, int value) {
            pending = (pending << width) | (value & ((1 << width) - 1));
            length += width;
            while (length >= 8) {
                length -= 8;
                bytes.write(pending >>> length);
            }
        }

        byte[] finish(ByteArrayOutputStream blocks) {
            if (length != 0) bytes.write(pending << (8 - length));
            bytes.writeBytes(blocks.toByteArray());
            return bytes.toByteArray();
        }
    }
}
