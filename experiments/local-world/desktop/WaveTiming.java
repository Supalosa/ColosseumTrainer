import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.function.Consumer;

/** Revision 243 MESSAGE_GAME bodies, emitted once per wave transition. */
final class WaveTiming {
    private final Consumer<byte[]> send;
    private int active, completed, waveStart, runTicks;

    WaveTiming(Consumer<byte[]> send) {
        this.send = send;
    }

    void update(int tick, int wave, String phase) {
        if (wave == 0 || "dead".equals(phase)) {
            active = completed = 0;
        } else if ("active".equals(phase)) {
            if (active == wave) return;
            if (completed != wave - 1 || wave == 1) runTicks = 0;
            waveStart = tick;
            active = wave;
            completed = 0;
            message("@mes_hl_red@" + (wave == 12
                ? "Sol Heredit jumps down from his seat..." : "Wave: " + wave) + "</col>");
        } else if ("cleared".equals(phase)) {
            if (active != wave) return;
            completed = wave;
            active = 0;
            int elapsed = tick - waveStart;
            runTicks += elapsed;
            // The recorded Sol total is 1467 ticks for 1466 ticks of active
            // intervals. Count the final tick once and exclude intermissions.
            int tenths = (wave == 12 ? runTicks + 1 : elapsed) * 6;
            String duration = String.format(Locale.ROOT, "@mes_hl_red@%d:%02d.%d0</col>",
                tenths / 600, tenths / 10 % 60, tenths % 10);
            message("Wave " + wave + " completed! Wave duration: " + duration);
            if (wave == 12) message("Colosseum duration: " + duration + ".");
        } else {
            active = 0;
        }
    }

    private void message(String text) {
        // Smart type 0 (GAMEMESSAGE), no sender, null-terminated ASCII.
        send.accept(("\0\0" + text + "\0").getBytes(StandardCharsets.US_ASCII));
    }
}
