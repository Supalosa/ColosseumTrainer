import java.io.*;
import java.util.*;
import net.runelite.api.JagexColor;

// Convert the trainer's baked cache poses into actual game-client Models.
// Static faces share vertices within each pose to respect the native projection limit.
final class Avatar {
    private final fv[] frames;
    private final int[] lengths;
    private final int idle;

    Avatar(String path) throws IOException {
        try (DataInputStream in = new DataInputStream(new BufferedInputStream(new FileInputStream(path)))) {
            idle = in.readInt();
            frames = new fv[idle + in.readInt()];
            lengths = new int[frames.length];
            for (int i = 0; i < frames.length; i++) {
                lengths[i] = in.readInt();
                frames[i] = readModel(in);
            }
        }
    }

    fv pose(boolean moving, long millis) {
        int first = moving ? idle : 0, end = moving ? frames.length : idle;
        int total = 0;
        for (int i = first; i < end; i++) total += lengths[i];
        int time = (int)(millis % total);
        for (int i = first; i < end; i++) if ((time -= lengths[i]) < 0) return frames[i];
        return frames[first];
    }

    private static int vertex(fv m, Map<Long,Integer> vertices, DataInputStream in) throws IOException {
        int x = Math.round(in.readFloat()*128);
        int y = Math.round(-in.readFloat()*128) - 10;
        int z = Math.round(-in.readFloat()*128);
        long key = ((long)x << 32) | ((long)(y & 65535) << 16) | (z & 65535);
        Integer known = vertices.get(key);
        if (known != null) return known;
        if (m.bb >= 6500) throw new IOException("Pose exceeds client vertex limit");
        int index = m.bb++;
        m.pe[index] = x;
        m.op[index] = y;
        m.wy[index] = z;
        vertices.put(key, index);
        return index;
    }

    private static fv readModel(DataInputStream in) throws IOException {
        fv m = new fv();
        int n = m.wq = in.readInt();
        m.pe = new float[6500];
        m.op = new float[6500];
        m.wy = new float[6500];
        m.by = new int[n];
        m.bq = new int[n];
        m.bh = new int[n];
        m.ba = new int[n];
        m.bz = new int[n];
        m.bo = new int[n];
        Map<Long,Integer> vertices = new HashMap<>();
        for (int i = 0; i < n; i++) {
            m.by[i] = vertex(m,vertices,in);
            m.bq[i] = vertex(m,vertices,in);
            m.bh[i] = vertex(m,vertices,in);
            m.ba[i] = m.bz[i] = JagexColor.rgbToHSL(in.readInt(), .8) & 65535;
            m.bo[i] = -1;
        }
        m.calculateBoundsCylinder();
        return m;
    }
}
