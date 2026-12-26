import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

/** Revision 243's WORLDLIST_FETCH (6500) polls a URL request. Supply the
 * single local world without depending on a server or a live world list. */
final class OfflineWorldList extends dm {
    static final String URL_SPEC = "http://127.0.0.1/fortis/worlds";
    private final byte[] list;

    OfflineWorldList(boolean secure, int world) {
        super(secure, 243);
        byte[] names = "127.0.0.1\0Fortis\0".getBytes(StandardCharsets.US_ASCII);
        int length = 11 + names.length;
        list = ByteBuffer.allocate(4 + length)
            .putInt(length).putShort((short)1) // header, world count
            .putShort((short)world).putInt(1) // world ID, members
            .put(names).put((byte)0).putShort((short)1).array(); // location, population
    }

    @Override public ds aq(URL url, short unused) {
        if (!URL_SPEC.equals(url.toExternalForm())) return super.aq(url, unused);
        ds response = new ds(url);
        response.aj = list;
        response.ax = 0; // completed, distinct from the pending sentinel (-1)
        return response;
    }
}
