import java.nio.ByteBuffer;

/** Revision 243's world-coordinate projectile packet. The game client owns
 * interpolation, actor tracking and rendering of the cached spot animation. */
final class ProjectilePackets {
    static final int RECORD_SIZE = 20;
    private ProjectilePackets() {}

    static void send(WorldSession session, client game, NpcPackets npcs, byte[] frame, int offset, int count) {
        if (count == 0) return;
        var input = ByteBuffer.wrap(frame, offset, count * RECORD_SIZE);
        var view = game.getTopLevelWorldView();
        var player = game.getLocalPlayer();
        int plane = view.getPlane() << 28;
        for (int i = 0; i < count; i++) {
            int id = input.getChar(), start = input.getChar(), end = input.getChar();
            int from = input.getChar(), to = input.getChar();
            int source = plane | input.getChar() << 14 | input.getChar();
            int target = plane | input.getChar() << 14 | input.getChar();
            int graphic = input.getChar();
            if (id == 1446 || id == 2674 || id == 2265) {
                // All three artillery effects stay on the marked world tile.
                var tile = net.runelite.api.coords.LocalPoint.fromWorld(view,target >> 14 & 16383,target & 16383);
                if (tile != null) {
                    int z = net.runelite.api.Perspective.getTileHeight(game,tile,view.getPlane());
                    view.getGraphicsObjects().addLast(new bx((df)view,id,view.getPlane(),
                        tile.getX(),tile.getY(),z,start,game.getGameCycle()));
                }
                continue;
            }
            if (graphic != 0 && to == 0)
                player.createSpotAnim(1+from,graphic,graphic == 2254 ? 64 : 124,end);
            int sourceId = actor(from, player.getId()), targetId = actor(to, player.getId());
            // The trainer supplies timing and locations. Estimate the launch
            // and impact heights from each model while it is available.
            var shooter = from == 0 ? player : view.npcs().byIndex(from);
            var victim = to == 0 ? player : view.npcs().byIndex(to);
            int launch = shooter == null ? 96 : Math.max(96, shooter.getLogicalHeight() * 2 / 3);
            int impact = to == 65535 ? 0 : victim == null ? 64 : Math.max(64, victim.getLogicalHeight() / 2);
            // MAP_PROJANIM_V5 samples from the revision 243 run. Heights,
            // slope and initial travel are independent of the victim model.
            int slope = 12, progress = 32;
            switch (id) {
                case 2673: launch=200; impact=138; slope=16; progress=0; break;
                case 9: launch=163; impact=146; slope=15; progress=64; break;
                case 130: launch=172; impact=124; slope=16; progress=64; break;
                case 2520: launch=158; impact=100; slope=0; progress=40; break;
                case 1459: launch=172; impact=146; slope=14; break;
                case 2126: launch=250; impact=124; slope=32; progress=40; break;
                case 2291: launch=156; impact=146; slope=255; progress=11; break;
                case 2007: launch=127; impact=127; slope=127; progress=0; break;
                case 2681: case 2683: case 2685:
                    int slot = npcs.launchSlot(from,id);
                    launch=NpcPackets.orbHeight(slot); impact=50; slope=127;
                    progress=slot==0 ? 50 : 0;
                    break;
            }
            var packet = ByteBuffer.allocate(27);
            packet.putInt(Integer.reverseBytes(target)).putInt(source);
            packet.put((byte)(128+slope));
            packet.put((byte)(targetId >>> 16)).put((byte)targetId).put((byte)(targetId >>> 8));
            packet.putShort((short)start);
            packet.putShort(Short.reverseBytes((short)(id ^ 128)));
            packet.putShort(Short.reverseBytes((short)(launch ^ 128)));
            packet.put((byte)sourceId).put((byte)(sourceId >>> 8)).put((byte)(sourceId >>> 16));
            packet.putShort(Short.reverseBytes((short)(end ^ 128)));
            packet.putShort(Short.reverseBytes((short)(impact ^ 128)));
            packet.putShort((short)(progress ^ 128));
            session.deliver(jo.ec, packet.array());
        }
    }

    private static int actor(int index, int playerId) {
        if (index == 65535) return 0; // stationary world point
        return index == 0 ? -1 - playerId : index + 1;
    }
}
