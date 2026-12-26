import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;

public final class WaveTimingCheck {
    private static final ArrayDeque<String> packets = new ArrayDeque<>();

    private static void expect(String message) {
        String actual = packets.remove();
        if (!actual.equals("\0\0" + message + "\0")) throw new AssertionError(actual);
    }

    public static void main(String[] args) {
        WaveTiming timing = new WaveTiming(body -> packets.add(new String(body, StandardCharsets.US_ASCII)));
        timing.update(86,1,"countdown");
        timing.update(91,1,"active");
        timing.update(92,1,"active");
        timing.update(113,1,"cleared");
        timing.update(114,1,"cleared");
        expect("@mes_hl_red@Wave: 1</col>");
        expect("Wave 1 completed! Wave duration: @mes_hl_red@0:13.20</col>");
        timing.update(132,2,"active");
        timing.update(140,2,"dead");
        timing.update(141,2,"cleared");
        expect("@mes_hl_red@Wave: 2</col>");
        if (!packets.isEmpty()) throw new AssertionError(packets);

        // Last continuous run in the recording, including intermissions.
        int[] starts = {1793,1830,1889,2001,2079,2210,2365,2487,2685,2870,3086,3283};
        int[] ends = {1815,1877,1988,2056,2189,2346,2473,2652,2859,3058,3271,3460};
        String[] durations = {"0:13.20","0:28.20","0:59.40","0:33.00","1:06.00","1:21.60",
            "1:04.80","1:39.00","1:44.40","1:52.80","1:51.00"};
        for (int i=0; i<12; i++) {
            timing.update(starts[i]-5,i+1,"countdown");
            timing.update(starts[i],i+1,"active");
            timing.update(ends[i],i+1,"cleared");
            if (i<11) {
                expect("@mes_hl_red@Wave: " + (i+1) + "</col>");
                expect("Wave " + (i+1) + " completed! Wave duration: @mes_hl_red@" + durations[i] + "</col>");
            }
        }
        expect("@mes_hl_red@Sol Heredit jumps down from his seat...</col>");
        expect("Wave 12 completed! Wave duration: @mes_hl_red@14:40.20</col>");
        expect("Colosseum duration: @mes_hl_red@14:40.20</col>.");
        timing.update(3500,12,"active");
        timing.update(3602,12,"cleared");
        expect("@mes_hl_red@Sol Heredit jumps down from his seat...</col>");
        expect("Wave 12 completed! Wave duration: @mes_hl_red@1:01.80</col>");
        expect("Colosseum duration: @mes_hl_red@1:01.80</col>.");
        if (!packets.isEmpty()) throw new AssertionError(packets);
    }
}
