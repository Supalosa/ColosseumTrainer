import java.nio.ByteBuffer;
import net.runelite.api.GameState;

/** Revision 241's post-login handoff for the local Fortis session. */
final class WorldEntry {
    // A 104x104 scene anchored at (1776,3056), centered on region 7216.
    private static final int CHUNK_X = 228;
    private static final int CHUNK_Y = 388;
    private static final int PLAYER_BYTES = 4608;

    private WorldEntry() {}

    static void enter(client game, byte[] spawn) {
        if (!game.isClientThread() || game.getGameState() != GameState.LOGIN_SCREEN)
            throw new IllegalStateException("World entry requires the title screen on the client thread");
        if (spawn.length != PLAYER_BYTES)
            throw new IllegalArgumentException("Invalid local player list");

        // One local slot followed by 2046 remote slots in the worker's
        // bit-packed player list. The regular region rebuild immediately
        // follows, with Y big-endian, X little-endian and a reserved short.
        xi packet = client.ad.af;
        ByteBuffer.wrap(packet.ah).put(spawn)
            .putShort((short) CHUNK_Y)
            .putShort(Short.reverseBytes((short) CHUNK_X))
            .putShort((short) 0);
        packet.ab = 0;

        // Match the original client's successful session setup after its
        // first read. The session already owns an in-memory packet writer.
        // Stable local identity for RuneLite's per-player plugin settings.
        // Revision 241 encodes account ID 1 and player slot 1 separately.
        game.qi = 2280055478350453875L;
        client.dz = 1756482021;
        client.lf.ac(671615701);
        dx.ad((byte) -29);     // reset session state, widgets and player list
        client.dr.az(packet, (byte) 44);
        client.eh = client.dz * 2090488137; // local player as camera target
        fp.el = kr.an;
        nf.ja = -2141056587;   // no previously loaded center chunk
        dp.ct(packet, (byte) -39);
        client.ad.ac = null;
        client.kq = false;

        // Let the client's own map loader, scene builder and GPU callbacks
        // finish loading. Setting LOGGED_IN here would skip that work.
        if (game.getGameState() != GameState.LOADING)
            throw new IllegalStateException("Client did not begin the Fortis rebuild");

        // One-time session defaults. This revision uses 16384 units per turn.
        // The cache's own scripts set the small/large viewport limits and
        // initial zoom. Subsequent wheel and camera input stays with the client.
        game.setCameraPitchTarget(2800);
        game.runScript(604, 100, 800, 100, 800);
        game.runScript(42, 265, 265);
    }
}
