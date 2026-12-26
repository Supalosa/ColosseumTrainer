// CheerpJ 5.1 WasmGC stalls the client during repeated library-mode calls.
// Keep the polling loop in Java. Only synchronous primitive calls cross to JS.
public final class WasmDesktop {
    static native int pendingFrames();
    private static native int nextLength();
    private static native int nextWord(int offset);
    private static native boolean keybinds();
    private static native void chars(int a, int b, int c, int d);
    private static int packed(String text, int i) {
        return text.charAt(i) | text.charAt(i+1) << 16;
    }
    private static native void pair(int first, int second);
    private static native void publish(int channel);
    private static final int STATUS=0, SETTINGS=1, COMMAND=2;

    // The client and the status reporter share the native string buffer.
    private static synchronized void send(int channel, String text) {
        // Four pairs of UTF-16 units per call. Keep the short tail unpadded.
        int i=0;
        for (; i+8<=text.length(); i+=8)
            chars(packed(text,i),packed(text,i+2),packed(text,i+4),packed(text,i+6));
        for (; i<text.length(); i+=2)
            pair(text.charAt(i), i+1<text.length() ? text.charAt(i+1) : -1);
        publish(channel);
    }

    // Called on RuneLite's client cycle, independently of the status reporter.
    static void flushCommands(WorldSession session) {
        String command;
        while ((command=session.command()) != null) send(COMMAND,command);
    }

    static void receiveTick(WorldSession session) {
        int length=nextLength();
        if (length<0) return;
        byte[] frame=new byte[length];
        for (int i=0;i<length;i+=4) {
            int word=nextWord(i);
            frame[i]=(byte)word;
            if (i+1<length) frame[i+1]=(byte)(word>>>8);
            if (i+2<length) frame[i+2]=(byte)(word>>>16);
            if (i+3<length) frame[i+3]=(byte)(word>>>24);
        }
        session.receive(frame);
    }

    public static void main(String[] args) throws Exception {
        try {
            OfflineDesktop app = new OfflineDesktop();
            boolean connected = args.length == 4;
            if (connected) app.connect(args[2],args[3]);
            app.start(Integer.parseInt(args[0]),args[1]);
            String lastTiming = "";
            for (;;) {
                if (keybinds()) app.openKeybinds();
                String status = app.status();
                int index = status.indexOf(" timing=");
                if (index >= 0) {
                    String timing = status.substring(index+8);
                    if (!timing.isEmpty() && !timing.equals(lastTiming))
                        send(SETTINGS,app.frameSettings());
                    lastTiming = timing;
                }
                send(STATUS,status);
                Thread.sleep(status.startsWith("LOGGED_IN") ? 60 : 150);
            }
        } catch (Throwable error) {
            send(STATUS,"Failed "+error);
            throw error;
        }
    }
}
