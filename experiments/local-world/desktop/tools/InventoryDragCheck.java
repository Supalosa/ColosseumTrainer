/** Decode the revision 243 IF_BUTTOND body from the recorded inventory swap. */
public final class InventoryDragCheck {
    public static void main(String[] args) {
        // The writer retains the opcode at offset zero.
        byte[] data = {0, (byte)0x95,0,0,0, 0,(byte)0x90, 0,0,(byte)0x95,0,
            0x69,0x74, 0,(byte)0x8c, (byte)0xd4,0x35};
        check(data, "{\"drag\":12,\"to\":16,\"item\":29801,\"other\":13652}");
        data[15] = (byte)0xf0; // 6512, little-endian with low byte offset
        data[16] = 0x19;
        check(data, "{\"drag\":12,\"to\":16,\"item\":29801,\"other\":0}");
        data[6] = data[14];
        check(data,null);
        data[6] = (byte)0x9c;
        check(data,null);
        data[6] = (byte)0x90;
        data[9] = 0;
        check(data,null);
        System.out.println("Inventory drag packet checks passed");
    }

    private static void check(byte[] packet, String expected) {
        String actual = ClientActions.inventoryDrag(packet);
        if (!java.util.Objects.equals(actual,expected)) throw new AssertionError(actual);
    }
}
