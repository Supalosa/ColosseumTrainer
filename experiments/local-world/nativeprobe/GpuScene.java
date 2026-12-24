import net.runelite.api.hooks.DrawCallbacks;

/** Native region loader's zone layout for RuneLite 1.13.1. */
final class GpuScene {
    // GPU SceneUploader visits all 23x23 eight-tile zones, including the
    // five-zone border on each side of the 13x13 playable world.
    private static final int BORDER = 40;
    private static final int EXTENDED = 184;

    static ei extend(cu world, int range) {
        ei scene = new ei(true, 4, EXTENDED, EXTENDED, range, eo.az,
                          new int[4][EXTENDED+1][EXTENDED+1]);
        world.aq = scene;
        world.hs();
        scene.on = new byte[4][EXTENDED][EXTENDED];
        scene.iu = BORDER;
        // The game uses a second, local tile index for actor and API access.
        // Scene.vx fills it as tiles are created in the extended index.
        scene.xc = new rl10[4][world.getSizeX()][world.getSizeY()];
        return scene;
    }

    /** On the client thread after plugin startup, before the first GPU frame. */
    static void upload(client game, NativeScene region) {
        DrawCallbacks callbacks = game.getDrawCallbacks();
        if (!game.isGpu() || callbacks == null || region.scene.iu != BORDER)
            throw new IllegalStateException("GPU scene upload needs active callbacks and extended region");
        callbacks.loadScene(region.world, region.scene);
        callbacks.swapScene(region.scene);
    }
}
