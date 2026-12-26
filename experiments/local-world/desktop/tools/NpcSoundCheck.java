/** Zone hit sounds are per actor, independent of swing and prayer sounds. */
public final class NpcSoundCheck {
    private static void check(int type, int expected, int... hits) {
        int actual = NpcPackets.hitSound(type,hits);
        if (actual != expected) throw new AssertionError(type+" gave "+actual);
    }

    public static void main(String[] args) {
        for (int type : new int[]{12810,12811,12814,12815,12816}) check(type,641,12,65535);
        check(12817,8225,33,16,0);
        check(12818,728,30);
        check(12818,0,0,65535);
        check(12817,0,65535,65535);
        check(12821,0,22,11,6);
    }
}
