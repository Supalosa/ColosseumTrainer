import java.io.*;
import java.nio.ByteBuffer;
import java.util.*;

/** A small slice of region 7216's raw cache files. No desktop dependencies. */
public final class CacheSource {
    private static final Map<String, byte[]> files = new TreeMap<>();
    private static Terrain tiles;
    private static List<Location> placements;

    interface Reader {
        byte[] get(int index, int group, int file);
    }

    static Reader reader;

    public static void load(String path) throws IOException {
        try (DataInputStream in = new DataInputStream(new BufferedInputStream(new FileInputStream(path)))) {
            if (in.readInt() != 7216) throw new IOException("Unexpected region in " + path);
            files.clear();
            tiles = null;
            placements = null;
            int count = in.readInt();
            for (int i=0; i<count; ++i) {
                String key = in.readUTF();
                int size = in.readInt();
                if (size < 0 || size > 16_777_216) throw new IOException("Unexpected file size for " + key);
                byte[] bytes = new byte[size];
                in.readFully(bytes);
                files.put(key, bytes);
            }
        }
    }

    static void save(String path) throws IOException {
        try (DataOutputStream out = new DataOutputStream(new BufferedOutputStream(new FileOutputStream(path)))) {
            out.writeInt(7216);
            out.writeInt(files.size());
            for (var entry : files.entrySet()) {
                out.writeUTF(entry.getKey());
                out.writeInt(entry.getValue().length);
                out.write(entry.getValue());
            }
        }
    }

    public static byte[] data(int index, int group) { return data(index, group, 0); }

    public static byte[] data(int index, int group, int file) {
        if (reader == null && files.isEmpty()) {
            try {
                load(new File("/app/region.pack").exists() ? "/app/region.pack" : "out/region.pack");
            } catch (IOException e) { throw new UncheckedIOException(e); }
        }
        String name = index + ":" + group + ":" + file;
        if (reader != null && !files.containsKey(name)) {
            byte[] bytes = reader.get(index, group, file);
            if (bytes != null) files.put(name, bytes);
        }
        return files.get(name);
    }

    // Map and location named groups have revision-dependent IDs. Use synthetic
    // negative slots for the two named lookups in this region-only pack.
    public static byte[] map() { return Objects.requireNonNull(data(5,-1), "Missing m28_48"); }
    public static byte[] land() { return Objects.requireNonNull(data(5,-2), "Missing l28_48"); }

    public static final class Terrain {
        public final int[][][] height = new int[4][64][64];
        public final int[][][] underlay = new int[4][64][64];
        public final int[][][] overlay = new int[4][64][64];
        public final int[][][] rotation = new int[4][64][64];
        public final int[][][] shape = new int[4][64][64];
        public final int[][][] flags = new int[4][64][64];

        Terrain(ByteBuffer in) {
            for (int p=0; p<4; p++) for (int x=0; x<64; x++) for (int y=0; y<64; y++) {
                int base = p == 0 ? 0 : height[p-1][x][y];
                while (true) {
                    int op = in.getShort() & 65535;
                    if (op == 0) {
                        // The arena's base plane is explicitly height-mapped.
                        height[p][x][y] = p == 0 ? 0 : base + 240;
                        break;
                    }
                    if (op == 1) {
                        int level = in.get() & 255;
                        height[p][x][y] = base + (level == 1 ? 0 : level * 8);
                        break;
                    }
                    if (op <= 49) {
                        shape[p][x][y] = (op - 2) / 4;
                        rotation[p][x][y] = (op - 2) & 3;
                        overlay[p][x][y] = in.getShort() & 65535;
                    } else if (op <= 81) flags[p][x][y] = op - 49;
                    else underlay[p][x][y] = op - 81;
                }
            }
            // This revision terminates map groups with a zero extension count.
            if (in.hasRemaining() && (in.remaining() != 1 || in.get() != 0))
                throw new IllegalArgumentException("Unsupported terrain extension");
        }
    }

    public static Terrain terrain() {
        if (tiles == null) tiles = new Terrain(ByteBuffer.wrap(map()));
        return tiles;
    }

    public static final class Location {
        public final int id, type, orientation, plane, x, y;
        Location(int id, int offset, int attributes) {
            this.id = id;
            type = attributes >> 2;
            orientation = attributes & 3;
            plane = offset >> 12;
            x = (offset >> 6) & 63;
            y = offset & 63;
        }
    }

    private static int smart(ByteBuffer bytes) {
        int hi = bytes.get() & 255;
        return hi < 128 ? hi : (hi - 128) * 256 + (bytes.get() & 255);
    }

    public static List<Location> locations() {
        if (placements != null) return placements;
        ByteBuffer in = ByteBuffer.wrap(land());
        var list = new ArrayList<Location>();
        int id = -1;
        while (true) {
            int delta = 0, part;
            do {
                part = smart(in);
                delta += part;
            } while (part == 32767);
            if (delta == 0) break;
            id += delta;
            int offset = 0, step;
            while ((step = smart(in)) != 0) {
                offset += step - 1;
                list.add(new Location(id, offset, in.get() & 255));
            }
        }
        if (in.hasRemaining()) throw new IllegalArgumentException("Trailing location data");
        return placements = Collections.unmodifiableList(list);
    }
}
