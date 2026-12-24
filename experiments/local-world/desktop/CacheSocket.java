import java.io.*;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.nio.ByteBuffer;
import java.nio.file.*;

/** Only handles archive reads from this tab's revision-pinned local pack. */
final class CacheSocket extends uu {
    private final ArrayDeque<ByteBuffer> replies = new ArrayDeque<>();
    private final RandomAccessFile pack;
    private final int pageSize;
    private final HashMap<Integer,byte[]> pages = new HashMap<>();
    private final int[][] offsets = new int[256][], sizes = new int[256][];
    private int available;
    volatile int requests;
    volatile String failure;
    // Plain JVM tests can still use the original random-access disk store.
    CacheSocket(String root) throws IOException {
        this(root,0);
    }
    CacheSocket(String root,int pageSize) throws IOException {
        this.pageSize=pageSize;
        pack=pageSize==0 ? new RandomAccessFile(root+"/cache.pack","r") : null;
        var table=ByteBuffer.wrap(Files.readAllBytes(Path.of(root,"cache.idx")));
        while(table.hasRemaining()){
            int id=table.getInt(), archive=id>>>16, group=id&65535;
            if(offsets[archive]==null) {
                offsets[archive]=new int[65536];
                sizes[archive]=new int[65536];
            }
            offsets[archive][group]=table.getInt();
            sizes[archive][group]=table.getInt();
        }
    }

    private static native byte[] readPage(int index);

    private void queue(int offset,int length) throws IOException {
        if (pack!=null) {
            byte[] response=new byte[length];
            pack.seek(offset);
            pack.readFully(response);
            replies.add(ByteBuffer.wrap(response));
            return;
        }
        // One JS call per unique page. JS5 chunks can span multiple pages.
        while(length>0) {
            int index=offset/pageSize, pos=offset%pageSize;
            byte[] page=pages.get(index);
            if (page==null) {
                page=readPage(index);
                if (page==null) throw new IOException("Unable to read cache page "+index);
                pages.put(index,page);
            }
            int take=Math.min(length,page.length-pos);
            if(take<=0) throw new EOFException("Short cache page "+index);
            replies.add(ByteBuffer.wrap(page,pos,take));
            offset+=take;
            length-=take;
        }
    }

    public void as(byte[] b,int off,int n) throws IOException {
        if (n!=4) throw new IOException("Invalid archive request");
        if (b[off]!=0 && b[off]!=1) return; // client state notifications
        int a=b[off+1]&255, g=(b[off+2]&255)<<8 | (b[off+3]&255);
        if (sizes[a]==null || sizes[a][g]==0) {
            failure="Missing cache group "+a+"/"+g;
            throw new IOException(failure);
        }
        try {
            queue(offsets[a][g],sizes[a][g]);
        } catch(IOException ex) {
            failure=ex.toString();
            throw ex;
        }
        available+=sizes[a][g];
        requests++;
    }
    public int ao(byte[] b,int off,int n) throws IOException {
        if (n>available) throw new EOFException();
        int done=0;
        while(done<n){
            var head=replies.element();
            int take=Math.min(n-done,head.remaining());
            head.get(b,off+done,take);
            if(!head.hasRemaining()) replies.remove();
            done+=take;
        }
        available-=done;
        return done;
    }
    public int aq(int unused) throws IOException {
        byte[] b=new byte[1];
        ao(b,0,1);
        return b[0]&255;
    }
    public int az(short unused){return available;}
    public int ah(){return available;}
    public int au(){return available;}
    public int ab(){return available;}
    public int ap() throws IOException{return aq(0);}
    public int aw() throws IOException{return aq(0);}
    public boolean an(int n,int unused){return available>=n;}
    public boolean al(int n){return available>=n;}
    public boolean ag(int n){return available>=n;}
    public boolean am(int n){return available>=n;}
    public boolean ak(int n){return available>=n;}
    public int aj(byte[] b,int off,int len,byte unused) throws IOException{return ao(b,off,len);}
    public void af(byte[] b,int off,int len,int unused) throws IOException{as(b,off,len);}
    public void ac(int unused){ad();}
    public void av(){ad();}
    public void ay(){ad();}
    public void ad(){
        if(failure==null) failure="Archive stream closed";
        System.out.println("[cache] "+failure);
        pages.clear();
        if(pack!=null) try {pack.close();} catch(IOException ignored){}
    }
}
