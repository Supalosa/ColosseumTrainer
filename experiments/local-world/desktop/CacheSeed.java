import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;

/** Populate only the generated game cache. Leave client preferences and
 * RuneLite profiles alone. All groups remain available via CacheSocket. */
final class CacheSeed {
    private static native byte[] read();

    static void install(String version) {
        Path dir = Path.of(System.getProperty("jagex.userhome"), "jagexcache", "oldschool", "LIVE");
        Path marker = dir.resolve("fortis-seed");
        try {
            if (Files.exists(marker) && version.equals(Files.readString(marker))
                    && Files.isRegularFile(dir.resolve("main_file_cache.dat2"))) return;
            byte[] seed = WasmFiles.ENABLED ? WasmFiles.read(WasmFiles.SEED, null) : read();
            if (seed == null) return;
            Files.createDirectories(dir);
            Files.deleteIfExists(marker);
            ByteBuffer input = ByteBuffer.wrap(seed);
            while (input.hasRemaining()) {
                int id = Short.toUnsignedInt(input.getShort());
                int size = input.getInt();
                if (id > 256 || size < 0 || size > input.remaining())
                    throw new IOException("Invalid cache seed");
                String suffix = id == 256 ? "dat2" : "idx" + id;
                Files.copy(new ByteArrayInputStream(seed, input.position(), size),
                    dir.resolve("main_file_cache." + suffix), StandardCopyOption.REPLACE_EXISTING);
                input.position(input.position() + size);
            }
            // Close each file before marking the complete set persistent.
            Files.writeString(marker, version);
        } catch (IOException err) {
            System.err.println("[desktop] Using local archive fallback: " + err);
        }
    }
}
