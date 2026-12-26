import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

// CheerpJ 5.1 WasmGC cannot return a JS Promise or typed array to Java.
// Fetch in JS and read the verified bytes from a temporary /str file.
final class WasmFiles {
    static final boolean ENABLED = Boolean.getBoolean("fortis.wasmGC");
    static final int SEED = -1, PLUGIN = -2;
    private static native void pathChar(int c);
    private static native int request(int index);
    private static native int state(int id);
    private static native void release(int id);

    static byte[] download(String path) throws IOException {
        return read(PLUGIN, path);
    }

    static byte[] read(int index, String path) throws IOException {
        int id;
        synchronized (WasmFiles.class) {
            if (path != null) path.chars().forEach(WasmFiles::pathChar);
            id = request(index);
        }
        try {
            int result;
            while ((result = state(id)) == 0) Thread.sleep(5);
            if (result < 0) throw new IOException("Browser read failed: " + index);
            return Files.readAllBytes(Path.of("/str/fortis-" + id));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException(e);
        } finally {
            release(id);
        }
    }
}
