import java.awt.*;
import java.awt.font.*;
import java.awt.geom.*;
import java.awt.image.*;
import java.awt.image.renderable.RenderableImage;
import java.text.AttributedCharacterIterator;
import java.util.Map;

/** Replay Java2D's exact pixels for repeated tile draws. Plugins still run
 * every frame, including projection, input, labels and overlay ordering. */
final class PolygonGraphics extends Graphics2D {
    private final Graphics2D g;
    private final int[] pixels;
    private final int width, height;
    private final Entry[] entries = new Entry[64];
    private int index, allocated;
    int hits, attempts, changed, background, bypassed;
    boolean tiles;
    WebGLOverlays webgl;

    // Any operation we cannot send to the scene compositor must be followed
    // by Java2D draws only. They share the original, higher UI layer.
    private Graphics2D java2d() {
        if (webgl!=null) webgl.fallback();
        return g;
    }

    PolygonGraphics(Graphics2D g, int[] pixels, int width, int height) {
        this.g = g;
        this.pixels = pixels;
        this.width = width;
        this.height = height;
    }

    boolean matches(Graphics2D graphics, int[] buffer, int w, int h) {
        return g == graphics && pixels == buffer && width == w && height == h;
    }

    void begin() {
        index = hits = attempts = changed = background = bypassed = 0;
        tiles = false;
    }

    private static final class Entry {
        int[] before, after;
        int[] x = new int[4], y = new int[4];
        Rectangle bounds;
        Shape clip;
        Color color;
        BasicStroke stroke;
        Object aa, control;
        boolean fill, captured;
        // Pairs of [start,end) offsets for the nonempty parts of an outline.
        int[] runs;
        int used;

        boolean samePoints(Polygon p) {
            for (int i=0; i<4; i++)
                if (x[i]!=p.xpoints[i] || y[i]!=p.ypoints[i]) return false;
            return true;
        }

        void remember(Polygon p) {
            for (int i=0; i<4; i++) {
                x[i]=p.xpoints[i];
                y[i]=p.ypoints[i];
            }
        }
    }

    public void draw(Shape s) {
        if (webgl!=null && webgl.shape(g,s,false)) return;
        if (!reuse(s,false)) java2d().draw(s);
    }
    public void fill(Shape s) {
        if (webgl!=null && webgl.shape(g,s,true)) return;
        if (!reuse(s,true)) java2d().fill(s);
    }

    private boolean reuse(Shape s, boolean fill) {
        if (!tiles || !(s instanceof Polygon) || ((Polygon)s).npoints != 4
                || index >= entries.length || !(g.getPaint() instanceof Color)
                || !AlphaComposite.SrcOver.equals(g.getComposite())) return false;
        Color color = g.getColor();
        if (color.getAlpha() == 0) return true;
        if (!g.getTransform().isIdentity() || !(g.getStroke() instanceof BasicStroke)) return false;
        BasicStroke stroke = (BasicStroke)g.getStroke();
        if (stroke.getLineWidth() > 8 || stroke.getMiterLimit() > 10 || stroke.getDashArray() != null)
            return false;
        Shape clip = g.getClip();
        if (clip != null && !(clip instanceof Rectangle)) return false;
        Polygon polygon = (Polygon)s;
        Entry e = entries[index];
        if (e == null) entries[index] = e = new Entry();
        // An added or removed tile can shift an entire sequence. Keep
        // matching entries in draw order without changing plugin dispatch.
        if (!e.samePoints(polygon) || fill != e.fill) {
            for (int j=index+1; j<entries.length && j<=index+4 && entries[j]!=null; j++) {
                Entry candidate=entries[j];
                if (candidate.fill==fill && candidate.samePoints(polygon)) {
                    entries[j]=e;
                    entries[index]=e=candidate;
                    break;
                }
            }
        }
        index++;
        attempts++;
        Object aa = g.getRenderingHint(RenderingHints.KEY_ANTIALIASING);
        Object control = g.getRenderingHint(RenderingHints.KEY_STROKE_CONTROL);
        if (!e.samePoints(polygon) || e.fill!=fill || !color.equals(e.color)
                || !stroke.equals(e.stroke) || aa!=e.aa || control!=e.control
                || !java.util.Objects.equals(clip,e.clip)) {
            // Wait for the same projection twice before snapshotting. A
            // moving camera can change every polygon on every frame.
            e.remember(polygon);
            e.fill=fill;
            e.color=color;
            e.stroke=stroke;
            e.aa=aa;
            e.control=control;
            e.clip=clip;
            e.captured=false;
            e.bounds=null;
            changed++;
            return false;
        }
        if (e.bounds == null) {
            Rectangle bounds = polygon.getBounds();
            int pad = fill ? 2 : 2 + (int)Math.ceil(Math.max(1,stroke.getLineWidth())
                * Math.max(2,stroke.getMiterLimit()) / 2);
            bounds.grow(pad, pad);
            bounds = bounds.intersection(new Rectangle(width, height));
            if (clip != null) bounds = bounds.intersection((Rectangle)clip);
            e.bounds = bounds;
        }
        Rectangle bounds = e.bounds;
        if (bounds.isEmpty() || (long)bounds.width * bounds.height > 262144) {
            bypassed++;
            return false;
        }
        if (e.captured) {
            if (replay(e)) {
                hits++;
                return true;
            }
            background++;
        }
        int count = bounds.width * bounds.height;
        int capacity = e.before == null ? 0 : e.before.length;
        if (capacity < count) {
            if (allocated + count - capacity > 1024 * 1024) {
                bypassed++;
                return false;
            }
            allocated += count - capacity;
            e.before = new int[count];
            e.after = new int[count];
        }
        e.captured = false;
        transfer(bounds, e.before, false);
        if (fill) g.fill(s); else g.draw(s);
        transfer(bounds, e.after, false);
        e.used=0;
        if (!fill && color.getAlpha()==255 && count>=4096) outlineRuns(e,count);
        e.captured = true;
        return true;
    }

    // With opaque SrcOver, a pixel that stayed transparent black had
    // zero coverage. Its future background is irrelevant. Keep every other
    // pixel, including those where the old background matched the stroke.
    private static void outlineRuns(Entry e, int count) {
        if (e.runs==null) e.runs=new int[4096];
        int i=0, used=0;
        while (i<count) {
            while (i<count && (e.before[i]|e.after[i])==0) i++;
            if (i==count) break;
            if (used==e.runs.length) return; // Dense fallback.
            e.runs[used++]=i;
            int end=Math.min(count,i+e.bounds.width-i%e.bounds.width);
            while (i<end && (e.before[i]|e.after[i])!=0) i++;
            e.runs[used++]=i;
        }
        e.used=used;
    }

    private boolean replay(Entry e) {
        Rectangle b = e.bounds;
        int pos = b.y * width + b.x;
        if (e.used!=0) {
            // Validate the entire footprint before writing anything.
            for (int k=0; k<e.used; k+=2) {
                int i=e.runs[k], end=e.runs[k+1];
                int base=pos+(i/b.width)*(width-b.width);
                for (; i<end; i++) if (pixels[base+i]!=e.before[i]) return false;
            }
            for (int k=0; k<e.used; k+=2) {
                int i=e.runs[k], end=e.runs[k+1];
                int base=pos+(i/b.width)*(width-b.width);
                for (; i<end; i++) pixels[base+i]=e.after[i];
            }
            return true;
        }
        for (int i = 0; i < b.width * b.height; i += b.width, pos += width)
            for (int j = 0; j < b.width; j++)
                if (pixels[pos+j] != e.before[i+j]) return false;
        transfer(b,e.after,true);
        return true;
    }

    private void transfer(Rectangle b, int[] saved, boolean restore) {
        int pos = b.y * width + b.x;
        for (int i = 0; i < b.width * b.height; i += b.width, pos += width) {
            if (restore) System.arraycopy(saved,i,pixels,pos,b.width);
            else System.arraycopy(pixels,pos,saved,i,b.width);
        }
    }

    // Keep graphics state on the original context, including when a plugin
    // requests a child context, changes the clip or restores its transform.
    public boolean drawImage(Image a, AffineTransform b, ImageObserver c) { return java2d().drawImage(a, b, c); }
    public void drawImage(BufferedImage a, BufferedImageOp b, int c, int d) { java2d().drawImage(a, b, c, d); }
    public void drawRenderedImage(RenderedImage a, AffineTransform b) { java2d().drawRenderedImage(a, b); }
    public void drawRenderableImage(RenderableImage a, AffineTransform b) { java2d().drawRenderableImage(a, b); }
    public void drawString(String a, int b, int c) {
        if (webgl==null || !webgl.text(g,a,b,c)) java2d().drawString(a,b,c);
    }
    public void drawString(String a, float b, float c) {
        if (webgl==null || !webgl.text(g,a,b,c)) java2d().drawString(a,b,c);
    }
    public void drawString(AttributedCharacterIterator a, int b, int c) { java2d().drawString(a, b, c); }
    public void drawString(AttributedCharacterIterator a, float b, float c) { java2d().drawString(a, b, c); }
    public void drawGlyphVector(GlyphVector a, float b, float c) { java2d().drawGlyphVector(a, b, c); }
    public boolean hit(Rectangle a, Shape b, boolean c) { return g.hit(a, b, c); }
    public GraphicsConfiguration getDeviceConfiguration() { return g.getDeviceConfiguration(); }
    public void setComposite(Composite a) { g.setComposite(a); }
    public void setPaint(Paint a) { g.setPaint(a); }
    public void setStroke(Stroke a) { g.setStroke(a); }
    public void setRenderingHint(RenderingHints.Key a, Object b) { g.setRenderingHint(a, b); }
    public Object getRenderingHint(RenderingHints.Key a) { return g.getRenderingHint(a); }
    public void setRenderingHints(Map<?,?> a) { g.setRenderingHints(a); }
    public void addRenderingHints(Map<?,?> a) { g.addRenderingHints(a); }
    public RenderingHints getRenderingHints() { return g.getRenderingHints(); }
    public void translate(int a, int b) { g.translate(a, b); }
    public void translate(double a, double b) { g.translate(a, b); }
    public void rotate(double a) { g.rotate(a); }
    public void rotate(double a, double b, double c) { g.rotate(a, b, c); }
    public void scale(double a, double b) { g.scale(a, b); }
    public void shear(double a, double b) { g.shear(a, b); }
    public void transform(AffineTransform a) { g.transform(a); }
    public void setTransform(AffineTransform a) { g.setTransform(a); }
    public AffineTransform getTransform() { return g.getTransform(); }
    public Paint getPaint() { return g.getPaint(); }
    public Composite getComposite() { return g.getComposite(); }
    public void setBackground(Color a) { g.setBackground(a); }
    public Color getBackground() { return g.getBackground(); }
    public Stroke getStroke() { return g.getStroke(); }
    public void clip(Shape a) { g.clip(a); }
    public FontRenderContext getFontRenderContext() { return g.getFontRenderContext(); }
    public Graphics create() {
        if (webgl==null) return g.create();
        PolygonGraphics child=new PolygonGraphics((Graphics2D)g.create(),pixels,width,height);
        child.webgl=webgl;
        return child;
    }
    public Color getColor() { return g.getColor(); }
    public void setColor(Color a) { g.setColor(a); }
    public void setPaintMode() { g.setPaintMode(); }
    public void setXORMode(Color a) { g.setXORMode(a); }
    public Font getFont() { return g.getFont(); }
    public void setFont(Font a) { g.setFont(a); }
    public FontMetrics getFontMetrics(Font a) { return g.getFontMetrics(a); }
    public Rectangle getClipBounds() { return g.getClipBounds(); }
    public void clipRect(int a, int b, int c, int d) { g.clipRect(a, b, c, d); }
    public void setClip(int a, int b, int c, int d) { g.setClip(a, b, c, d); }
    public Shape getClip() { return g.getClip(); }
    public void setClip(Shape a) { g.setClip(a); }
    public void copyArea(int a, int b, int c, int d, int e, int f) { java2d().copyArea(a, b, c, d, e, f); }
    public void drawLine(int a, int b, int c, int d) {
        if (webgl==null || !webgl.segment(g,a,b,c,d)) java2d().drawLine(a,b,c,d);
    }
    public void drawRect(int x,int y,int w,int h) {
        if (webgl==null || !webgl.rectangle(g,x,y,w,h,false)) java2d().drawRect(x,y,w,h);
    }
    public void fillRect(int a, int b, int c, int d) {
        if (webgl==null || !webgl.rectangle(g,a,b,c,d,true)) java2d().fillRect(a,b,c,d);
    }
    public void clearRect(int a, int b, int c, int d) { java2d().clearRect(a, b, c, d); }
    public void drawRoundRect(int a, int b, int c, int d, int e, int f) {
        if (webgl==null) g.drawRoundRect(a, b, c, d, e, f); else draw(new RoundRectangle2D.Double(a,b,c,d,e,f));
    }
    public void fillRoundRect(int a, int b, int c, int d, int e, int f) {
        if (webgl==null) g.fillRoundRect(a, b, c, d, e, f); else fill(new RoundRectangle2D.Double(a,b,c,d,e,f));
    }
    public void drawOval(int a, int b, int c, int d) {
        if (webgl==null) g.drawOval(a, b, c, d); else draw(new Ellipse2D.Double(a,b,c,d));
    }
    boolean cacheDots;
    private final Map<Color,BufferedImage> dots=new java.util.HashMap<>();

    // OverlayUtil.renderMinimapLocation paints two opaque 4px antialiased
    // ovals. Cache only the source coverage. Java2D clips and composites
    // against the current minimap at the plugin's current coordinates.
    private boolean dot(int x,int y) {
        if (!(g.getPaint() instanceof Color) || g.getColor().getAlpha()!=255 ||
                !AlphaComposite.SrcOver.equals(g.getComposite()) ||
                g.getRenderingHint(RenderingHints.KEY_ANTIALIASING)!=RenderingHints.VALUE_ANTIALIAS_ON ||
                g.getRenderingHint(RenderingHints.KEY_STROKE_CONTROL)!=RenderingHints.VALUE_STROKE_DEFAULT ||
                !g.getTransform().isIdentity()) return false;
        Color color=g.getColor();
        BufferedImage tile=dots.get(color);
        if (tile==null) {
            if (dots.size()>=32) dots.clear();
            tile=new BufferedImage(4,4,BufferedImage.TYPE_INT_ARGB_PRE);
            Graphics2D small=tile.createGraphics();
            try {
                small.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
                small.setColor(color);
                small.fillOval(0,0,4,4);
            } finally { small.dispose(); }
            dots.put(color,tile);
        }
        return g.drawImage(tile,x,y,null);
    }

    public void fillOval(int a, int b, int c, int d) {
        if (cacheDots && c==4 && d==4 && dot(a,b)) return;
        if (webgl==null) g.fillOval(a, b, c, d); else fill(new Ellipse2D.Double(a,b,c,d));
    }
    public void drawArc(int a, int b, int c, int d, int e, int f) {
        if (webgl==null) g.drawArc(a, b, c, d, e, f); else draw(new Arc2D.Double(a,b,c,d,e,f,Arc2D.OPEN));
    }
    public void fillArc(int a, int b, int c, int d, int e, int f) {
        if (webgl==null) g.fillArc(a, b, c, d, e, f); else fill(new Arc2D.Double(a,b,c,d,e,f,Arc2D.PIE));
    }
    public void drawPolyline(int[] a, int[] b, int c) {
        if (webgl==null || !webgl.poly(g,a,b,c,false,false)) java2d().drawPolyline(a,b,c);
    }
    public void drawPolygon(int[] a, int[] b, int c) {
        if (webgl==null || !webgl.poly(g,a,b,c,false,true)) java2d().drawPolygon(a,b,c);
    }
    public void fillPolygon(int[] a, int[] b, int c) {
        if (webgl==null || !webgl.poly(g,a,b,c,true,true)) java2d().fillPolygon(a,b,c);
    }
    public boolean drawImage(Image a, int b, int c, ImageObserver d) {
        if (webgl!=null && a instanceof BufferedImage
                && webgl.sprite(g,a,b,c,a.getWidth(null),a.getHeight(null))) return true;
        return java2d().drawImage(a,b,c,d);
    }
    public boolean drawImage(Image a, int b, int c, int d, int e, ImageObserver f) {
        if (webgl!=null && webgl.sprite(g,a,b,c,d,e)) return true;
        return java2d().drawImage(a,b,c,d,e,f);
    }
    public boolean drawImage(Image a, int b, int c, Color d, ImageObserver e) { return java2d().drawImage(a, b, c, d, e); }
    public boolean drawImage(Image a, int b, int c, int d, int e, Color f, ImageObserver z) { return java2d().drawImage(a, b, c, d, e, f, z); }
    public boolean drawImage(Image a, int b, int c, int d, int e, int f, int z, int h, int i, ImageObserver j) { return java2d().drawImage(a, b, c, d, e, f, z, h, i, j); }
    public boolean drawImage(Image a, int b, int c, int d, int e, int f, int z, int h, int i, Color j, ImageObserver k) { return java2d().drawImage(a, b, c, d, e, f, z, h, i, j, k); }
    public void dispose() { g.dispose(); }
}
