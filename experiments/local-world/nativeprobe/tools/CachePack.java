import com.displee.cache.CacheLibrary;
import com.google.gson.Gson;
import java.nio.file.*;
import java.util.Arrays;

/** Desktop only. Keep the disk cache and supplied XTEA keys outside the web root. */
public final class CachePack {
    static class Entry { int mapsquare; int[] key; }

    public static void main(String[] args) throws Exception {
        String dir = args[0];
        var entries = new Gson().fromJson(Files.readString(Path.of(dir,"xteas.json")), Entry[].class);
        int[] key = Arrays.stream(entries).filter(e -> e.mapsquare == 7216).findFirst()
            .orElseThrow(() -> new IllegalArgumentException("Missing supplied key for 7216")).key;
        var disk = CacheLibrary.create(dir);
        try {
            CacheSource.reader = (i,g,f) -> {
                if (i == 5 && g == -1) return disk.data(5, "m28_48");
                if (i == 5 && g == -2) return disk.data(5, "l28_48", key);
                return disk.data(i,g,f);
            };
            byte[] melee = CacheSource.data(2,14,4118);
            if (!Arrays.equals(melee,new byte[]{1,0,83,14,14,0}))
                throw new IllegalArgumentException("Unsupported Protect from Melee varbit");
            CacheSource.data(2,16,83);
            var terrain = CacheSource.terrain();
            var objects = CacheSource.locations();
            System.out.printf("7216: terrain %d bytes, land %d bytes, %d placements, center height %d%n",
                CacheSource.map().length, CacheSource.land().length, objects.size(), terrain.height[0][30][36]);
            if (terrain.height[0][30][36] != 1360 || objects.isEmpty())
                throw new IllegalArgumentException("Unexpected Colosseum layout");
            for (var loc : objects) {
                if (CacheSource.data(2,6,loc.id) == null)
                    throw new IllegalArgumentException("Missing object " + loc.id);
            }
            for (int p=0;p<4;p++) for (int x=0;x<64;x++) for (int y=0;y<64;y++) {
                int under = terrain.underlay[p][x][y], over = terrain.overlay[p][x][y];
                if (under > 0) CacheSource.data(2,1,under-1);
                if (over > 0) CacheSource.data(2,4,over-1);
            }
            for (String line : Files.readAllLines(Path.of(args[2]))) {
                int model = Integer.parseInt(line);
                if (CacheSource.data(7,model) == null) throw new IllegalArgumentException("Missing model " + model);
            }
            CacheSource.save(args[1]);
        } finally {
            disk.close();
        }
    }
}
