import java.nio.ByteBuffer;

/** Revision 241's world-coordinate projectile packet. The game client owns
 * interpolation, actor tracking and rendering of the cached spot animation. */
final class ProjectilePackets {
    private ProjectilePackets() {}

    static void send(WorldSession session, client game, byte[] frame, int offset, int count) {
        if (count == 0) return;
        var input = ByteBuffer.wrap(frame, offset, count * 18);
        var view = game.getTopLevelWorldView();
        var player = game.getLocalPlayer();
        int plane = view.getPlane() << 28;
        for (int i = 0; i < count; i++) {
            int id = input.getChar(), start = input.getChar(), end = input.getChar();
            int from = input.getChar(), to = input.getChar();
            int source = plane | input.getChar() << 14 | input.getChar();
            int target = plane | input.getChar() << 14 | input.getChar();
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
                case 1459: launch=172; impact=146; slope=14; break;
                case 2126: launch=250; impact=124; slope=32; progress=40; break;
                case 2291: launch=156; impact=146; slope=255; progress=11; break;
                case 2007: launch=127; impact=127; slope=127; progress=0; break;
                case 2681: case 2683: case 2685:
                    launch=300+(id-2681)*50; impact=50; slope=127;
                    progress=launch==300 ? 50 : 0;
                    break;
            }
            var packet = ByteBuffer.allocate(27);
            packet.putShort((short)start);
            packet.putShort((short)(id ^ 128)); // big-endian with low byte +128
            packet.put((byte)(targetId >>> 16)).put((byte)targetId).put((byte)(targetId >>> 8));
            packet.putShort(Short.reverseBytes((short)progress));
            packet.putShort(Short.reverseBytes((short)(source >>> 16)));
            packet.putShort(Short.reverseBytes((short)source));
            packet.putShort((short)launch);
            packet.putShort(Short.reverseBytes((short)(impact ^ 128)));
            packet.putShort(Short.reverseBytes((short)end));
            packet.put((byte)(sourceId >>> 16)).putShort((short)sourceId);
            packet.putInt(target);
            packet.put((byte)(128 - slope));
            session.deliver(jc.dy, packet.array());
        }
    }

    private static int actor(int index, int playerId) {
        if (index == 65535) return 0; // stationary world point
        return index == 0 ? -1 - playerId : index + 1;
    }
}
