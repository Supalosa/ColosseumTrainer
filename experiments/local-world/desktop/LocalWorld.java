import net.runelite.api.GameState;

/** Runs on RuneLite's client thread. The worker supplies the first player
 * update and subsequent ticks. The client owns map loading and rendering. */
final class LocalWorld {
    private final client game;
    final WorldSession session;
    private boolean entered;
    private final WavePreload models = new WavePreload();
    private boolean controlsOpen;
    // The map may finish before the setup wizard supplies the layout.
    volatile boolean awaitingSetup, sceneLoaded, startingPlugins;
    private int idleCycles;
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
                if (startingPlugins && ready) {
                    if (idleCycles++ % 30 == 0) session.deliver(jo.ay, new byte[0]);
                    return false;
                }
                if (awaitingSetup) {
                    // No worker ticks yet. Keep the local connection alive
                    // while retaining the initial packet for the chosen UI.
                    if (idleCycles++ % 30 == 0) session.deliver(jo.ay, new byte[0]);
                    if (!sceneLoaded && models.ready(game)) {
                        // A viewport is needed for the first GL scene callback.
                        // Only open the root while the wizard covers the game.
                        // The normal IF_RESYNC installs the chosen layout later.
                        if (Boolean.getBoolean("fortis.warmPoses") && Boolean.getBoolean("fortis.webglZones"))
                            session.layout().openRoot(session);
                        sceneLoaded = true;
                    }
                    return false;
                }
                if (!ready) WorldEntry.instance(game);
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
