import java.awt.image.BufferedImage;
import java.util.Arrays;
import net.runelite.api.MainBufferProvider;
import net.runelite.api.hooks.DrawCallbacks;

/** Frame plumbing for the 1.13.1 injected client's desktop GPU plugin. */
final class GpuFrame {
    // The offline region currently uses baked colour and untextured models.
    // Give the native texture provider an empty archive and a real brightness.
    private static final class Textures extends vi {
        Textures() {
            super(false, false);
            br = new int[0][];
        }
    }

    static void setup(client game) {
        if (game.getTextureProvider() == null) {
            Textures empty = new Textures();
            ps.nz = new ec(empty, empty, 128, .8, 128);
        }
        viewport(game);
    }

    private static void viewport(client game) {
        // The offline loop skips the normal interface layout (setViewportShape).
        // Mirror the injected client's field stores for a full canvas viewport.
        client.fl = client.ff = 0;
        client.fg = 774731919 * game.getCanvasWidth();
        client.fu = -427520423 * game.getCanvasHeight();
        client.fv = -1424982617 * game.get3dZoom();
    }

    static void begin(client game) {
        viewport(game);
        // A transition from software can leave an opaque RGB provider in
        // place until the next canvas resize. Rebind only if still necessary.
        MainBufferProvider b = (MainBufferProvider)game.getBufferProvider();
        if (game.isGpu() && (!((BufferedImage)b.getImage()).getColorModel().hasAlpha()
                || b.getWidth() != game.getCanvasWidth() || b.getHeight() != game.getCanvasHeight())) {
            cv.qv = new tx(game.getCanvasWidth(), game.getCanvasHeight(), game.getCanvas(), false);
            game.getRasterizer().resetRasterClipping();
            b = (MainBufferProvider)game.getBufferProvider();
        }
        Arrays.fill(b.getPixels(), 0, b.getWidth() * b.getHeight(), 0);
    }

    static void present(client game) {
        // The desktop outer run loop calls to.cb after afh(). Engine calls
        // afh() directly, so use that same presentation step exactly once.
        DrawCallbacks callbacks = game.getDrawCallbacks();
        if (callbacks == null) throw new IllegalStateException("Missing GPU draw callbacks");
        callbacks.draw(0);
    }
}
