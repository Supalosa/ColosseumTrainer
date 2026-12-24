import java.io.IOException;

/**
 * Loginless transport for the supplied revision. The local envelope names the
 * packet type and length. Only its body is readable by the client's socket.
 * Never accepts a host, a socket delegate or an arbitrary packet identifier.
 */
final class LocalTransport extends uu {
    private byte[] bytes = new byte[0];
    private int cursor;
    private boolean closed;
    int received;

    LocalTransport() {
        client.ad.ae(this);
    }

    void deliver(client game, jc type, byte[] body) {
        co writer = client.ad;
        if (closed || writer.ar() != this || writer.ac != null || remaining() != 0)
            throw new IllegalStateException("Local channel unavailable");
        bytes = body;
        cursor = 0;
        writer.ac = type;
        writer.am = body.length * 287470953;
        game.iz(-1553432484);
        if (remaining()!=0 || writer.ac!=null)
            throw new IllegalStateException("Incomplete local packet");
        received++;
    }

    private int remaining() { return bytes.length-cursor; }
    private int read(byte[] dest,int off,int len) throws IOException {
        if (closed || len<0 || len>remaining()) throw new IOException("Short local frame");
        System.arraycopy(bytes,cursor,dest,off,len);
        cursor+=len;
        return len;
    }
    private int one() { return remaining()==0 ? -1 : bytes[cursor++]&255; }
    public boolean an(int n,int unused) { return !closed && remaining()>=n; }
    public boolean al(int n){return an(n,0);}
    public boolean ag(int n){return an(n,0);}
    public boolean am(int n){return an(n,0);}
    public boolean ak(int n){return an(n,0);}
    public int aj(byte[] b,int off,int len,byte unused) throws IOException{return read(b,off,len);}
    public int ao(byte[] b,int off,int len) throws IOException{return read(b,off,len);}
    public int aq(int unused){return remaining();}
    public int az(short unused){return one();}
    public int ah(){return one();}
    public int au(){return one();}
    public int ab(){return one();}
    public int ap(){return remaining();}
    public int aw(){return remaining();}
    public void af(byte[] b,int off,int len,int unused) throws IOException{as(b,off,len);}
    public void as(byte[] b,int off,int len) throws IOException {
        throw new IOException("Unsupported client packet in offline mode");
    }
    public void ac(int unused){closed=true;}
    public void ad(){closed=true;}
    public void av(){closed=true;}
    public void ay(){closed=true;}
}
