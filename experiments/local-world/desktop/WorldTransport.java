import java.io.IOException;

/** Body-only, in-memory session endpoint for the supplied revision 243 client. */
final class WorldTransport extends vo {
    private final client game;
    private byte[] body = new byte[0];
    private int cursor;
    private boolean closed;
    int received, written;

    WorldTransport(client game) {
        this.game = game;
        // Initialize the normal client-side packet writer for a standalone
        // session. Outgoing bytes terminate here and never leave this tab.
        client.ar.ax = new zx(new int[4]);
        client.ar.aw(this);
    }

    void deliver(jo type, byte[] frame) {
        var writer = client.ar;
        if (closed || writer.ad() != this || writer.an != null || remaining() != 0)
            throw new IllegalStateException("Local transport unavailable after " + received + " packets");
        body = frame;
        cursor = 0;
        writer.an = type;
        writer.ab = body.length * 981113117;
        game.jh(-1699810053);
        if (remaining() != 0 || writer.an != null)
            throw new IllegalStateException("Incomplete packet " + received);
        received++;
    }

    private int remaining() { return body.length - cursor; }
    public boolean ao(int n, byte unused) { return !closed && remaining() >= n; }
    public boolean ab(int n) { return ao(n,(byte)0); }
    public boolean ag(int n) { return ao(n,(byte)0); }
    public boolean aq(int n) { return ao(n,(byte)0); }
    public int ak() { return au(); }
    public int ax(byte[] b, int off, int n, byte unused) throws IOException { return as(b,off,n); }
    public int as(byte[] b, int off, int n) throws IOException {
        if (!ao(n,(byte)0) || n < 0) throw new IOException("Short local frame");
        System.arraycopy(body,cursor,b,off,n);
        cursor += n;
        return n;
    }
    public int al(int unused) { return remaining(); }
    public int ad() { return remaining(); }
    public int aw() { return remaining(); }
    public int at(byte unused) { return remaining() == 0 ? -1 : body[cursor++] & 255; }
    public int af() { return at((byte)0); }
    public int au() { return at((byte)0); }
    public int ap() { return at((byte)0); }

    // ClientActions already handled supported packets at enqueue time.
    // Terminate the combined byte stream here, including all telemetry.
    public void aj(byte[] b, int off, int n, byte unused) throws IOException { an(b,off,n); }
    public void an(byte[] b, int off, int n) throws IOException {
        if (closed) throw new IOException("Local transport closed");
        written += n;
    }
    public void ac(byte unused) { closed = true; }
    public void ar() { closed = true; }
    public void av() { closed = true; }
    public void ae() { closed = true; }
}
