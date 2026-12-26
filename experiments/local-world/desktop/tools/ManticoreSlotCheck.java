/** Replay the charge state immediately before each shot in all six orders. */
public final class ManticoreSlotCheck {
    public static void main(String[] args) {
        int[] ids = {2681,2683,2685};
        for (int first : ids) for (int second : ids) for (int third : ids) {
            if (first == second || first == third || second == third) continue;
            int[] charges = {first,second,third};
            for (int i=0; i<charges.length; i++) {
                int slot = NpcPackets.orbSlot(charges,charges[i]);
                if (slot != i || NpcPackets.orbHeight(slot) != 300+100*i)
                    throw new AssertionError("Wrong launch height for slot "+i);
                charges[i] = 65535;
            }
        }
    }
}
