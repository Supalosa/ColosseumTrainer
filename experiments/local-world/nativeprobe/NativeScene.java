import net.runelite.api.JagexColor;

/** Offline world bootstrap for the 1.13.1 injected client. All distances are model units. */
public final class NativeScene {
    public final cu world;
    public final ei scene;
    private static final int OFFSET = 16, SIZE = 104, RANGE = 25;
    private final int ground;

    public NativeScene(client game) {
        this(game, false);
    }

    public NativeScene(client game, boolean extended) {
        fz.cw = game;
        world = new cu(0, SIZE, SIZE, RANGE, eo.az);
        gd.dt = jr.mt = world;
        world.al = (28 * 64 - OFFSET) * -1851725689;
        world.ak = (48 * 64 - OFFSET) * 1941151877;
        scene = extended ? GpuScene.extend(world, RANGE) : world.aq;
        scene.lp = world.getBaseX();
        scene.rr = world.getBaseY();
        scene.jj = scene.ma = 0;
        scene.iy = scene.tl = SIZE;
        if (!extended) scene.xc = scene.jx;
        ei.ci(RANGE);
        fa.aj(6400); // Far clip plane defaults to zero before the desktop map loader.
        // The local region has no surrounding streaming zones. Mark the range
        // visible and let the scene's software projector clip to the viewport.
        ei.ey.clear();
        ei.dx.set(0, ei.dx.size());
        CacheSource.Terrain t = CacheSource.terrain();
        ground = -t.height[0][30][36];
        for (int plane=0; plane<4; plane++) loadTerrain(t,plane);
    }

    // Region 7216 uses primary RGB paints. Use the solid primary colour for
    // the outer water overlay in place of animated textures.
    private static int color(int group, int id) {
        if (id == 0) return 0;
        byte[] def = CacheSource.data(2, group, id - 1);
        for (int p = 0; def != null && p < def.length; ) {
            int code = def[p++] & 255;
            if (code == 1) return (def[p] & 255) << 16 | (def[p+1] & 255) << 8 | def[p+2] & 255;
            if (code == 7) p += 3;
            else if (code == 2) p++;
            else if (code == 0) break;
        }
        return 0;
    }

    // Blend underlay colours over the nearby ground, then use the native
    // HSL palette (Engine sets the client's display brightness to 0.8).
    private static int blend(int[][] rgb, int x, int y) {
        int r = 0, g = 0, b = 0, n = 0;
        for (int i = Math.max(x-4,0); i <= Math.min(x+5,63); ++i)
            for (int j = Math.max(y-4,0); j <= Math.min(y+5,63); ++j) {
                int c = rgb[i][j];
                if (c == 0) continue;
                r += c >> 16;
                g += c >> 8 & 255;
                b += c & 255;
                ++n;
            }
        return n == 0 ? 0 : (r/n << 16) | (g/n << 8) | (b/n);
    }

    private static int shade(int rgb) {
        int hsl = JagexColor.rgbToHSL(rgb, 1.0) & 65535;
        return (hsl & ~127) | Math.max(2, (hsl & 127) * 84 / 128);
    }

    private void loadTerrain(CacheSource.Terrain t,int plane) {
        int[][] h = scene.getTileHeights()[plane];
        int border = scene.iu;
        int[][] colors = new int[64][64];
        for (int i=0; i<=64; ++i) for (int j=0; j<=64; ++j) {
            int x = i+OFFSET, y = j+OFFSET;
            int height = -t.height[plane][Math.min(63,i)][Math.min(63,j)];
            world.getTileHeights()[plane][x][y] = height;
            h[x+border][y+border] = height;
            if (i<64 && j<64) {
                colors[i][j] = color(1, t.underlay[plane][i][j]);
                byte flags = (byte)t.flags[plane][i][j];
                world.getTileSettings()[plane][x][y] = flags;
                scene.on[plane][x+border][y+border] = flags;
            }
        }
        for (int i=0; i<64; ++i) for (int j=0; j<64; ++j) {
            int x = i+OFFSET+border, y = j+OFFSET+border;
            int overlay = t.overlay[plane][i][j];
            if (overlay == 0 && t.underlay[plane][i][j] == 0) continue;
            int shape = overlay == 0 ? 0 : t.shape[plane][i][j]+1;
            int underRGB = blend(colors, i, j);
            int overRGB = color(4, overlay);
            if (overRGB == 0xff00ff) continue; // transparent cutout
            int under = shade(underRGB), over = shade(overRGB);
            scene.fq(plane, x, y, shape, t.rotation[plane][i][j], -1,
                h[x][y], h[x+1][y], h[x+1][y+1], h[x][y+1],
                under,under,under,under, over,over,over,over, underRGB,overRGB);
        }
    }

    public void draw(int[] pixels, int width, int height, int centerX, int centerY,
                     int pitch, int yaw, int distance, fv model, int orientation) {
        draw(pixels,width,height,centerX,centerY,pitch,yaw,distance,model,orientation,centerX,centerY);
    }

    // The engine binds the frame buffer and clipping bounds before the frame
    // callback. Keep that buffer in place and use the real scene traversal.
    public void draw(int[] pixels, int width, int height, int centerX, int centerY,
                     int pitch, int yaw, int distance, fv model, int orientation,
                     int playerX, int playerY) {
        java.util.Arrays.fill(pixels,0);
        double p = pitch * Math.PI / 1024, a = yaw * Math.PI / 1024;
        int east = centerX + (int)Math.round(distance * Math.cos(p) * Math.sin(a));
        int north = centerY - (int)Math.round(distance * Math.cos(p) * Math.cos(a));
        int vertical = ground - (int)Math.round(distance * Math.sin(p));
        // Locked camera fields in the injected build. Its high-resolution angle
        // stores use 16384 steps per turn while the controller uses 2048.
        client.kn = true;
        client.jj = new uy(pitch * 8);
        client.jf = new uy(yaw * 8);
        dy.jx = east * -1672666393;
        jz.jc = north * -1735611721;
        ib.jb = vertical * -1469852999;
        if (model != null) scene.gb(0,playerX,playerY,ground,60,model,orientation,0L,false);
        try {
            ei.ic(scene,east,vertical,north,client.jj,client.jf,3,centerX,centerY,false);
        } finally {
            ei.pb(scene); // Remove temporary renderables before the next frame.
        }
    }
}
