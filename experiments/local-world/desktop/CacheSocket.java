import java.io.*;
import java.util.ArrayDeque;
import java.util.LinkedHashMap;
import java.util.Map;
import java.nio.ByteBuffer;
import java.nio.file.*;

/** Only handles archive reads from this tab's revision-pinned local pack. */
final class CacheSocket extends vo {
    private final ArrayDeque<ByteBuffer> replies = new ArrayDeque<>();
    private final RandomAccessFile pack;
    private final int pageSize;
    // Retain the startup working set without accumulating the entire pack.
    // Queued slices retain their backing pages until consumed. An evicted
    // page can be read again from the browser's verified disk cache.
    private final Map<Integer,byte[]> pages = new LinkedHashMap<Integer,byte[]>(256,0.75f,true) {
        protected boolean removeEldestEntry(Map.Entry<Integer,byte[]> eldest) {
            return (long)size()*pageSize > 64L*1024*1024;
        }
    };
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
        // The JS5 ID space is sparse. Allocate only the occupied range of
        // each archive, including gaps, so lookups remain constant time.
        int[] lengths = new int[256];
        for (int pos=0; pos<table.limit(); pos+=12) {
            int id = table.getInt(pos), archive = id >>> 16;
            lengths[archive] = Math.max(lengths[archive], (id & 65535)+1);
        }
        while(table.hasRemaining()){
            int id=table.getInt(), archive=id>>>16, group=id&65535;
            if(offsets[archive]==null) {
                offsets[archive]=new int[lengths[archive]];
                sizes[archive]=new int[lengths[archive]];
            }
            offsets[archive][group]=table.getInt();
            sizes[archive][group]=table.getInt();
        }
    }

    private static final boolean TRACE = Boolean.getBoolean("fortis.traceArchives");
    private static native void trace(int archive, int group);
    private static native byte[] readPage(int index);

    private void queue(int offset,int length) throws IOException {
        if (pack!=null) {
            byte[] response=new byte[length];
            pack.seek(offset);
            pack.readFully(response);
            replies.add(ByteBuffer.wrap(response));
            return;
        }
        // One JS call per page miss. JS5 chunks can span multiple pages.
        while(length>0) {
            int index=offset/pageSize, pos=offset%pageSize;
            byte[] page=pages.get(index);
            if (page==null) {
                page=WasmFiles.ENABLED ? WasmFiles.read(index, null) : readPage(index);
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

    public void an(byte[] b,int off,int n) throws IOException {
        if (n!=4) throw new IOException("Invalid archive request");
        if (b[off]!=0 && b[off]!=1) return; // client state notifications
        int a=b[off+1]&255, g=(b[off+2]&255)<<8 | (b[off+3]&255);
        if (sizes[a]==null || g>=sizes[a].length || sizes[a][g]==0) {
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
        if (TRACE) trace(a,g);
    }
    public int as(byte[] b,int off,int n) throws IOException {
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
    public int at(byte unused) throws IOException {
        byte[] b=new byte[1];
        as(b,0,1);
        return b[0]&255;
    }
    public int al(int unused){return available;}
    public int af() throws IOException{return at((byte)0);}
    public int au() throws IOException{return at((byte)0);}
    public int ap() throws IOException{return at((byte)0);}
    public int ad() throws IOException{return available;}
    public int aw() throws IOException{return available;}
    public boolean ao(int n,byte unused){return available>=n;}
    public boolean ab(int n){return available>=n;}
    public boolean ag(int n){return available>=n;}
    public boolean aq(int n){return available>=n;}
    public int ak() throws IOException { return au(); }
    public int ax(byte[] b,int off,int len,byte unused) throws IOException{return as(b,off,len);}
    public void aj(byte[] b,int off,int len,byte unused) throws IOException{an(b,off,len);}
    public void ac(byte unused){ar();}
    public void av(){ar();}
    public void ae(){ar();}
    public void ar(){
        if(failure==null) failure="Archive stream closed";
        System.out.println("[cache] "+failure);
        pages.clear();
        if(pack!=null) try {pack.close();} catch(IOException ignored){}
    }
}
