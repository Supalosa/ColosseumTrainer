import java.io.IOException;

/** Body-only, in-memory session endpoint for the supplied revision 241 client. */
final class WorldTransport extends uu {
    private final client game;
    private byte[] body = new byte[0];
    private int cursor;
    private boolean closed;
    int received, written;

    WorldTransport(client game) {
        this.game = game;
        // Initialize the normal client-side packet writer for a standalone
        // session. Outgoing bytes terminate here and never leave this tab.
        client.ad.aj = new yj(new int[4]);
        client.ad.ae(this);
    }

    void deliver(jc type, byte[] frame) {
        co writer = client.ad;
        if (closed || writer.ar() != this || writer.ac != null || remaining() != 0)
            throw new IllegalStateException("Local transport unavailable after " + received + " packets");
        body = frame;
        cursor = 0;
        writer.ac = type;
        writer.am = body.length * 287470953;
        game.iz(-1553432484);
        if (remaining() != 0 || writer.ac != null)
            throw new IllegalStateException("Incomplete packet " + received);
        received++;
    }

    private int remaining() { return body.length - cursor; }
    public boolean an(int n, int unused) { return !closed && remaining() >= n; }
    public boolean al(int n) { return an(n,0); }
    public boolean ag(int n) { return an(n,0); }
    public boolean am(int n) { return an(n,0); }
    public boolean ak(int n) { return an(n,0); }
    public int aj(byte[] b, int off, int n, byte unused) throws IOException { return ao(b,off,n); }
    public int ao(byte[] b, int off, int n) throws IOException {
        if (!an(n,0) || n < 0) throw new IOException("Short local frame");
        System.arraycopy(body,cursor,b,off,n);
        cursor += n;
        return n;
    }
    public int aq(int unused) { return remaining(); }
    public int ap() { return remaining(); }
    public int aw() { return remaining(); }
    public int az(short unused) { return remaining() == 0 ? -1 : body[cursor++] & 255; }
    public int ah() { return az((short)0); }
    public int au() { return az((short)0); }
    public int ab() { return az((short)0); }

    // ClientActions already handled supported packets at enqueue time.
    // Terminate the combined byte stream here, including all telemetry.
    public void af(byte[] b, int off, int n, int unused) throws IOException { as(b,off,n); }
    public void as(byte[] b, int off, int n) throws IOException {
        if (closed) throw new IOException("Local transport closed");
        written += n;
    }
    public void ac(int unused) { closed = true; }
    public void ad() { closed = true; }
    public void av() { closed = true; }
    public void ay() { closed = true; }
}
