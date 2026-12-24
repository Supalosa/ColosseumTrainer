import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;

/** The native model path for the supplied revision-236 Colosseum cache slice. */
final class Objects7216 {
    private static final class ModelArchive extends vi {
        ModelArchive() { super(false, false); }
        @Override public byte[] loadData(int group, int file) {
            return Objects.requireNonNull(CacheSource.data(7, group, file), "Missing model " + group);
        }
    }

    // 1.13.1's ObjectComposition decoder reads four-byte model IDs from
    // opcodes 6 and 7. Revision 236 stores the same lists as unsigned shorts
    // under opcodes 1 and 5. Preserve the remaining opcodes byte-for-byte.
    static byte[] definition(int id) {
        byte[] raw = Objects.requireNonNull(CacheSource.data(2,6,id), "Missing object " + id);
        ByteBuffer in = ByteBuffer.wrap(raw);
        ByteBuffer out = ByteBuffer.allocate(raw.length * 2);
        while (in.hasRemaining()) {
            int start = in.position(), op = in.get() & 255;
            int bytes;
            switch (op) {
                case 1: case 5:
                    int count = in.get() & 255;
                    out.put((byte)(op == 1 ? 6 : 7)).put((byte)count);
                    for (int i=0; i<count; ++i) {
                        out.putInt(in.getShort() & 65535);
                        if (op == 1) out.put(in.get());
                    }
                    continue;
                case 2: case 30: case 31: case 32: case 33: case 34:
                    while (in.get() != 0) { }
                    bytes = 0;
                    break;
                case 0: case 17: case 18: case 21: case 22: case 23: case 27:
                case 62: case 64: case 73: case 74: case 89: case 90:
                    bytes = 0;
                    break;
                case 14: case 15: case 19: case 28: case 29: case 39:
                case 69: case 75: case 81: case 95:
                    bytes = 1;
                    break;
                case 24: case 61: case 65: case 66: case 67: case 68:
                case 70: case 71: case 72: case 82:
                    bytes = 2;
                    break;
                case 40: case 41:
                    bytes = 4 * (in.get() & 255);
                    break;
                case 78:
                    bytes = 4;
                    break;
                case 79:
                    in.position(in.position()+6);
                    bytes = 2 * (in.get() & 255);
                    break;
                default:
                    throw new IllegalArgumentException("Unexpected opcode " + op + " in object " + id);
            }
            in.position(in.position()+bytes);
            out.put(raw, start, in.position()-start);
        }
        return Arrays.copyOf(out.array(), out.position());
    }

    static int place(ei scene, int offsetX, int offsetY) {
        vi old = at.cr;
        at.cr = new ModelArchive();
        try {
            Map<Integer,or> definitions = new HashMap<>();

            int placed = 0;
            for (CacheSource.Location loc : CacheSource.locations()) {
                int[][] h = scene.le.getTileHeights()[loc.plane];
                or def = definitions.computeIfAbsent(loc.id, id -> new or(new xw(definition(id)), id, true));
                int rotation = loc.orientation;
                int w = (rotation & 1) == 0 ? def.getSizeX() : def.getSizeY();
                int l = (rotation & 1) == 0 ? def.getSizeY() : def.getSizeX();
                int x = offsetX + loc.x, y = offsetY + loc.y;
                int xa = x + w/2, xb = x + (w+1)/2, ya = y + l/2, yb = y + (l+1)/2;
                int height = (h[xa][ya]+h[xa][yb]+h[xb][ya]+h[xb][yb]) >> 2;
                int cx = x*128 + w*64, cy = y*128 + l*64;
                int type = loc.type;
                // Native ObjectComposition combines, rotates, lights and contours
                // the raw cache models before returning a game-client Model.
                fv model = or.wn(def, type == 11 ? 10 : type, type == 2 ? rotation+4 : rotation,
                    h, cx, height, cy, 0);
                if (model == null) continue;
                long tag = x | (y << 7) | (2 << 14) | ((long)loc.id << 17);
                int flags = type | (rotation << 6);
                if (type == 22) {
                    scene.aa(loc.plane,x,y,height,model,tag,flags);
                } else if (type <= 3) {
                    int next = (rotation+1)&3;
                    fv other = type == 2 ? or.wn(def,2,next,h,cx,height,cy,0) : null;
                    int mask = (type == 1 || type == 3 ? 16 : 1) << rotation;
                    scene.bc(loc.plane,x,y,height,model,other,mask,type == 2 ? 1 << next : 0,tag,flags);
                } else {
                    boolean large = type == 10 || type == 11;
                    if (!scene.bd(loc.plane,x,y,height,large ? w : 1,large ? l : 1,model,
                                  type == 11 ? 256 : 0,tag,flags)) continue;
                }
                placed++;
            }
            return placed;
        } finally {
            at.cr = old;
        }
    }
}
