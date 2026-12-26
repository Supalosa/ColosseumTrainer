import java.nio.ByteBuffer;
import net.runelite.api.GameState;

/** Revision 243's post-login handoff for the local Fortis session. */
final class WorldEntry {
    // A 104x104 scene anchored at (1776,3056), centered on region 7216.
    private static final int CHUNK_X = 228;
    private static final int CHUNK_Y = 388;
    private static final int PLAYER_BYTES = 4608;

    private WorldEntry() {}

    // After the regular map loader finishes, expose the arena as an instance
    // to both RuneLite APIs. Every local chunk maps to its original location.
    static void instance(client game) {
        df view = (df) game.getTopLevelWorldView();
        for (int plane=0; plane<4; plane++) {
            for (int x=0; x<13; x++) {
                for (int y=0; y<13; y++) {
                    int chunk = (plane << 24) | ((CHUNK_X - 6 + x) << 14) | ((CHUNK_Y - 6 + y) << 3);
                    client.qp.at[plane][x][y] = view.nu[plane][x][y] = chunk;
                }
            }
        }
        client.qp.ao = view.bu = true;
    }

    static void enter(client game, byte[] spawn) {
        if (!game.isClientThread() || game.getGameState() != GameState.LOGIN_SCREEN)
            throw new IllegalStateException("World entry requires the title screen on the client thread");
        if (spawn.length != PLAYER_BYTES)
            throw new IllegalArgumentException("Invalid local player list");

        mz.je.ag((byte) -105); // Stop the original URL requester before replacing it.
        mz.je = new OfflineWorldList(game.qg, game.getWorld());

        // One local slot followed by 2046 remote slots in the worker's
        // bit-packed player list. The regular region rebuild immediately
        // follows, with a reserved short, X big-endian and Y little-endian.
        zd packet = client.ar.aj;
        ByteBuffer.wrap(packet.au).put(spawn)
            .putShort((short) 128)
            .putShort((short) (CHUNK_X ^ 128))
            .putShort(Short.reverseBytes((short) (CHUNK_Y ^ 128)));
        packet.ak = 0;

        // Match the original client's successful session setup after its
        // first read. The session already owns an in-memory packet writer.
        // Stable local identity for RuneLite's per-player plugin settings.
        // Revision 243 encodes account ID 1 and player slot 1 separately.
        game.qo = 9194726545602687623L;
        client.dx = 2102916229;
        lj.le(client.lw,1638217142);
        uu.ai((byte)16);
        db.fc(client.dp,packet,(byte)1);
        aa.by((byte)94);
        gu.jh = -655670905;
        ia.dk(packet,2052466530);
        client.ar.an = null;
        client.kx = false;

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
