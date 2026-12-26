import javax.sound.sampled.*;
import javax.sound.sampled.spi.MixerProvider;

/** Java Sound output for RuneLite's 22.05 kHz signed little-endian PCM. */
public final class BrowserAudio extends MixerProvider {
    private static final Mixer.Info INFO = new Mixer.Info("Web Audio", "Fortis", "Browser output", "1") {};
    private static final Output OUTPUT = new Output();
    private static final boolean BROWSER = Boolean.getBoolean("fortis.browser");

    public Mixer.Info[] getMixerInfo() {
        return BROWSER ? new Mixer.Info[]{INFO} : new Mixer.Info[0];
    }
    public Mixer getMixer(Mixer.Info info) {
        if (!BROWSER || (info != null && info != INFO)) throw new IllegalArgumentException();
        return OUTPUT;
    }

    private static native int queued();
    private static native void submit(byte[] data, int offset, int length, int channels);
    private static native void reset();
    // WasmGC native calls cannot take Java arrays. Batch four stereo frames
    // per call and reuse the JS scratch buffer for each 256-frame block.
    private static native void samples(int index, int a, int b, int c, int d);
    private static int word(byte[] data, int i) {
        return (data[i]&255) | (data[i+1]&255)<<8 | (data[i+2]&255)<<16 | data[i+3]<<24;
    }
    private static native void sample(int index, int a, int b);
    private static native void play(int length, int channels);
    private static native void silence(int frames);

    private static boolean silent(byte[] data, int start, int end) {
        for (int i=start; i<end; i++) if (data[i]!=0) return false;
        return true;
    }

    private abstract static class Base implements Line {
        boolean open;
        public void open() { open = true; }
        public void close() { open = false; }
        public boolean isOpen() { return open; }
        public Control[] getControls() { return new Control[0]; }
        public boolean isControlSupported(Control.Type type) { return false; }
        public Control getControl(Control.Type type) { throw new IllegalArgumentException(); }
        public void addLineListener(LineListener l) {}
        public void removeLineListener(LineListener l) {}
    }

    private static class Output extends Base implements Mixer {
        private final AudioFormat stereo = new AudioFormat(22050,16,2,true,false);
        private final AudioFormat mono = new AudioFormat(22050,16,1,true,false);
        private final DataLine.Info supported = new DataLine.Info(SourceDataLine.class,
            new AudioFormat[]{stereo,mono},0,Integer.MAX_VALUE);
        private Playback current;

        public Mixer.Info getMixerInfo() { return INFO; }
        public Line.Info getLineInfo() { return new Line.Info(Mixer.class); }
        public Line.Info[] getSourceLineInfo() { return new Line.Info[]{supported}; }
        public Line.Info[] getTargetLineInfo() { return new Line.Info[0]; }
        public Line.Info[] getSourceLineInfo(Line.Info i) {
            return isLineSupported(i) ? getSourceLineInfo() : new Line.Info[0];
        }
        public Line.Info[] getTargetLineInfo(Line.Info i) { return new Line.Info[0]; }
        public boolean isLineSupported(Line.Info i) { return i.matches(supported); }
        public int getMaxLines(Line.Info i) { return isLineSupported(i) ? 1 : 0; }
        public Line getLine(Line.Info i) throws LineUnavailableException {
            if (!isLineSupported(i)) throw new IllegalArgumentException();
            if (current != null && current.isOpen()) throw new LineUnavailableException();
            DataLine.Info request = (DataLine.Info)i;
            AudioFormat[] formats = request.getFormats();
            AudioFormat format = formats.length == 0 ? stereo : formats[formats.length-1];
            int size = request.getMaxBufferSize();
            current = new Playback(format, size > 0 ? size : 16384);
            return current;
        }
        public Line[] getSourceLines() {
            return current != null && current.isOpen() ? new Line[]{current} : new Line[0];
        }
        public Line[] getTargetLines() { return new Line[0]; }
        public void synchronize(Line[] lines, boolean maintain) { throw new IllegalArgumentException(); }
        public void unsynchronize(Line[] lines) { throw new IllegalArgumentException(); }
        public boolean isSynchronizationSupported(Line[] lines, boolean maintain) { return false; }
    }

    private static class Playback extends Base implements SourceDataLine {
        private AudioFormat format;
        private int size;
        private boolean running;
        private long frames;

        Playback(AudioFormat format, int size) { this.format = format; this.size = size; }
        public Line.Info getLineInfo() { return new DataLine.Info(SourceDataLine.class,format,size); }
        public void open(AudioFormat f, int bytes) {
            if (!OUTPUT.supported.isFormatSupported(f)) throw new IllegalArgumentException();
            format = f;
            size = bytes;
            open();
        }
        public void open(AudioFormat f) { open(f,size); }
        public AudioFormat getFormat() { return format; }
        public int getBufferSize() { return size; }
        public void start() { running = true; }
        public void stop() { running = false; }
        public boolean isRunning() { return running; }
        public boolean isActive() { return running && queued() > 0; }
        public void flush() { reset(); }
        public void close() { stop(); flush(); super.close(); }
        public void drain() {
            while (isActive()) {
                try { Thread.sleep(5); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); return; }
            }
        }
        // The client uses available bytes to pace its 256-frame writes.
        public int available() { return Math.max(0,size-queued()*format.getFrameSize()); }
        public int write(byte[] data, int offset, int length) {
            if (WasmFiles.ENABLED && silent(data,offset,offset+length)) {
                // Preserve the device clock without copying empty PCM to JS.
                silence(length / format.getFrameSize());
            } else if (WasmFiles.ENABLED) {
                for (int start=0; start<length; start+=1024) {
                    int count=Math.min(1024,length-start), base=offset+start, i=0;
                    for (; i+16<=count; i+=16) {
                        int p=base+i;
                        samples(i,word(data,p),word(data,p+4),word(data,p+8),word(data,p+12));
                    }
                    for (; i<count; i+=2) sample(i,data[base+i],data[base+i+1]);
                    play(count,format.getChannels());
                }
            } else submit(data,offset,length,format.getChannels());
            frames += length / format.getFrameSize();
            return length;
        }
        public long getLongFramePosition() { return Math.max(0,frames-queued()); }
        public int getFramePosition() { return (int)getLongFramePosition(); }
        public long getMicrosecondPosition() { return getLongFramePosition()*1000000/22050; }
        public float getLevel() { return AudioSystem.NOT_SPECIFIED; }
    }
}
