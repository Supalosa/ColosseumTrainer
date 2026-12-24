import net.runelite.api.GameState;

/** Runs on RuneLite's client thread. The worker supplies the first player
 * update and subsequent ticks. The client owns map loading and rendering. */
final class LocalWorld {
    private final client game;
    final WorldSession session;
    private boolean entered;
    private final WavePreload models = new WavePreload();
    private boolean controlsOpen;
    volatile boolean ready;
    volatile String error;

    LocalWorld(client game) {
        this.game = game;
        session = new WorldSession(game);
    }

    // ClientThread keeps this task queued for the next cycle while it returns false.
    boolean cycle() {
        try {
            GameState state = game.getGameState();
            if (!entered) {
                if (state == GameState.LOGIN_SCREEN) {
                    System.out.println("[desktop] Loading Fortis from local archives");
                    WorldEntry.enter(game, session.login());
                    models.ready(game);
                    entered = true;
                }
            } else if (state == GameState.LOGGED_IN) {
                session.poll();
                if (!ready) {
                    GameInterfaces.open(game, session);
                    System.out.println("[desktop] Opened interface " + game.getTopLevelInterfaceId());
                    ready = true;
                }
                if (!controlsOpen && models.ready(game)) {
                    session.openControls();
                    controlsOpen = true;
                }
            } else if (state != GameState.LOADING) {
                throw new IllegalStateException("Local world ended in state " + state);
            }
            return false;
        } catch (Exception | LinkageError ex) {
            error = ex.toString();
            ex.printStackTrace();
            return true;
        }
    }
}
