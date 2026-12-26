import java.awt.*;
import java.awt.font.FontRenderContext;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.awt.image.DataBufferInt;
import java.util.Arrays;
import java.util.LinkedHashMap;

/**
 * Graphics2D command encoder for ABOVE_SCENE. The command buffer is composited
 * before the RuneLite UI texture. When a plugin needs a Java-only operation,
 * keep the rest of that frame in the UI texture so it cannot be painted over
 * by a later WebGL draw. Child graphics share this same ordering barrier.
 */
final class WebGLOverlays {
    private static native int begin(int width,int height);
    private static native void clip(int x,int y,int w,int h);
    private static native void polygon(int argb,float stroke,float miter,int aa);
    private static native void point(float x,float y);
    private static native void points(float x0,float y0,float x1,float y1,float x2,float y2,float x3,float y3);
    private static native int endPath(int closed);
    private static native void rect(float x,float y,float w,float h,int argb,float stroke,int aa);
    private static native void line(float x1,float y1,float x2,float y2,int argb,float stroke,int aa);
    private static native int image(int id,float x,float y,float w,float h,int argb);
    private static native void bitmap(int id,int w,int h);
    private static native void pixels(int a,int b,int c,int d,int e,int f,int g,int h);
    private static native int finish();

    private boolean active;
    private int width,height,clipX,clipY,clipW,clipH,argb,aa;
    private float dx,dy,stroke,miter;
    private final float[] coords=new float[6];
    private float[] path=new float[128];
    private int nextId;
    private final LinkedHashMap<String,Label> labels=new LinkedHashMap<>(64,.75f,true);
    private final LinkedHashMap<BufferedImage,Sprite> sprites=new LinkedHashMap<>(16,.75f,true);
    private int[] scratch=new int[8];

    boolean start(int w,int h) {
        width=w;
        height=h;
        clipW=-1;
        active=begin(w,h)!=0;
        return active;
    }

    void complete() {
        active=false;
        finish();
    }

    void fallback() { active=false; }

    private boolean state(Graphics2D g, boolean fill, boolean sprite) {
        if (!active) return false;
        Composite composite=g.getComposite();
        if (!(composite instanceof AlphaComposite) || ((AlphaComposite)composite).getRule()!=AlphaComposite.SRC_OVER)
            return false;
        if (!sprite && !(g.getPaint() instanceof Color)) return false;
        int color=sprite ? -1 : g.getColor().getRGB();
        int alpha=Math.round((color>>>24)*((AlphaComposite)composite).getAlpha());
        argb=alpha<<24 | color&0xffffff;
        if (alpha==0) return true;

        AffineTransform t=g.getTransform();
        if (t.getType()>AffineTransform.TYPE_TRANSLATION) return false;
        dx=(float)t.getTranslateX();
        dy=(float)t.getTranslateY();
        Shape shape=g.getClip();
        if (shape!=null && !(shape instanceof Rectangle2D)) return false;
        int x=0,y=0,w=width,h=height;
        if (shape!=null) {
            Rectangle2D r=(Rectangle2D)shape;
            x=(int)Math.round(dx+r.getX());
            y=(int)Math.round(dy+r.getY());
            w=(int)Math.round(dx+r.getMaxX())-x;
            h=(int)Math.round(dy+r.getMaxY())-y;
        }
        if (w<=0 || h<=0) { argb=0; return true; }
        if (clipX!=x || clipY!=y || clipW!=w || clipH!=h) {
            clip(x,y,w,h);
            clipX=x; clipY=y; clipW=w; clipH=h;
        }
        aa=g.getRenderingHint(RenderingHints.KEY_ANTIALIASING)==RenderingHints.VALUE_ANTIALIAS_ON ? 1 : 0;
        stroke=0;
        miter=10;
        if (!fill) {
            if (!(g.getStroke() instanceof BasicStroke)) return false;
            BasicStroke bs=(BasicStroke)g.getStroke();
            if (bs.getDashArray()!=null || bs.getLineJoin()!=BasicStroke.JOIN_MITER
                    || bs.getEndCap()!=BasicStroke.CAP_SQUARE
                    || g.getRenderingHint(RenderingHints.KEY_STROKE_CONTROL)==RenderingHints.VALUE_STROKE_PURE)
                return false;
            stroke=bs.getLineWidth()==0 ? 1 : bs.getLineWidth();
            miter=bs.getMiterLimit();
        }
        return true;
    }

    boolean rectangle(Graphics2D g,float x,float y,float w,float h,boolean fill) {
        if (!state(g,fill,false)) return false;
        if ((argb>>>24)==0 || w<0 || h<0) return true;
        if (w==0 || h==0) {
            if (!fill) line(x+dx,y+dy,x+w+dx,y+h+dy,argb,stroke,aa);
        } else rect(x+dx,y+dy,w,h,argb,stroke,aa);
        return true;
    }

    boolean segment(Graphics2D g,float x,float y,float x2,float y2) {
        if (!state(g,false,false)) return false;
        if ((argb>>>24)!=0) line(x+dx,y+dy,x2+dx,y2+dy,argb,stroke,aa);
        return true;
    }

    boolean poly(Graphics2D g,int[] x,int[] y,int n,boolean fill,boolean closed) {
        if (!state(g,fill,false)) return false;
        if ((argb>>>24)==0 || n<(fill ? 3 : 2)) return true;
        if (n>x.length || n>y.length) return false;
        polygon(argb,stroke,miter,aa);
        int i=0;
        for (;i<=n-4;i+=4)
            points(x[i]+dx,y[i]+dy,x[i+1]+dx,y[i+1]+dy,x[i+2]+dx,y[i+2]+dy,x[i+3]+dx,y[i+3]+dy);
        for (;i<n;i++) point(x[i]+dx,y[i]+dy);
        return endPath(closed ? 1 : 0)!=0;
    }

    boolean shape(Graphics2D g,Shape s,boolean fill) {
        if (!active) return false;
        if (s instanceof Polygon) {
            Polygon p=(Polygon)s;
            return poly(g,p.xpoints,p.ypoints,p.npoints,fill,true);
        }
        if (s instanceof Rectangle2D) {
            Rectangle2D r=(Rectangle2D)s;
            return rectangle(g,(float)r.getX(),(float)r.getY(),(float)r.getWidth(),(float)r.getHeight(),fill);
        }
        if (!state(g,fill,false)) return false;
        if ((argb>>>24)==0) return true;
        // Flatten curves with subpixel tolerance. Multiple contours (e.g.
        // shapes with holes) need Java2D's winding and clipping rules.
        PathIterator p=s.getPathIterator(null,.25);
        int n=0;
        boolean closed=false;
        while (!p.isDone()) {
            int op=p.currentSegment(coords);
            if (op==PathIterator.SEG_CLOSE) closed=true;
            else {
                if (closed || (op==PathIterator.SEG_MOVETO && n!=0)
                        || (op!=PathIterator.SEG_MOVETO && op!=PathIterator.SEG_LINETO) || n>=4096)
                    return false;
                if (n==path.length) path=Arrays.copyOf(path,n*2);
                path[n++]=coords[0]+dx;
                path[n++]=coords[1]+dy;
            }
            p.next();
        }
        if (n<(fill ? 6 : 4)) return true;
        polygon(argb,stroke,miter,aa);
        int i=0;
        for (;i<=n-8;i+=8)
            points(path[i],path[i+1],path[i+2],path[i+3],path[i+4],path[i+5],path[i+6],path[i+7]);
        for (;i<n;i+=2) point(path[i],path[i+1]);
        return endPath(closed || fill ? 1 : 0)!=0;
    }

    private static final class Label {
        int id,w,h,pad,baseline;
        Font font;
        FontRenderContext context;
    }

    // Rasterize a white coverage mask with RuneLite's current font once.
    // Identical text at a different position or color shares the same mask.
    boolean text(Graphics2D g,String value,float x,float y) {
        if (!state(g,true,false)) return false;
        if ((argb>>>24)==0 || value.isEmpty()) return true;
        Font font=g.getFont();
        FontRenderContext context=g.getFontRenderContext();
        Label label=labels.get(value);
        if (label==null || !label.font.equals(font) || !label.context.equals(context)) {
            FontMetrics metrics=g.getFontMetrics();
            int pad=font.getSize()+1;
            int w=metrics.stringWidth(value)+pad*2, h=metrics.getHeight()+pad*2;
            if (w>512 || h>128 || w<=0 || h<=0) return false;
            label=new Label();
            label.font=font;
            label.context=context;
            label.w=w; label.h=h; label.pad=pad;
            label.baseline=metrics.getAscent()+pad;
            label.id=++nextId;
            labels.put(value,label);
            if (labels.size()>256) labels.remove(labels.keySet().iterator().next());
        }
        x+=dx-label.pad;
        y+=dy-label.baseline;
        if (image(label.id,x,y,label.w,label.h,argb)!=0) return true;
        BufferedImage mask=new BufferedImage(label.w,label.h,BufferedImage.TYPE_INT_ARGB);
        Graphics2D graphics=mask.createGraphics();
        try {
            graphics.setRenderingHints(g.getRenderingHints());
            graphics.setFont(font);
            graphics.setColor(Color.WHITE);
            graphics.drawString(value,label.pad,label.baseline);
        } finally { graphics.dispose(); }
        upload(label.id,label.w,label.h,((DataBufferInt)mask.getRaster().getDataBuffer()).getData());
        return image(label.id,x,y,label.w,label.h,argb)!=0;
    }

    private static final class Sprite {
        int id;
        int[] data;
    }

    boolean sprite(Graphics2D g,Image source,int x,int y,int w,int h) {
        if (!(source instanceof BufferedImage) || !state(g,true,true)) return false;
        BufferedImage img=(BufferedImage)source;
        int iw=img.getWidth(),ih=img.getHeight();
        if ((argb>>>24)==0 || w==0 || h==0) return true;
        if (iw>512 || ih>128 || w<0 || h<0) return false;
        if ((iw!=w || ih!=h) && g.getRenderingHint(RenderingHints.KEY_INTERPOLATION)!=null
                && g.getRenderingHint(RenderingHints.KEY_INTERPOLATION)!=RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR)
            return false;
        // Plugin sprites are mutable, including subimages of shared rasters.
        // Snapshot straight ARGB rows so reuse cannot freeze animated icons.
        int count=iw*ih;
        if (scratch.length<count) scratch=new int[count];
        img.getRGB(0,0,iw,ih,scratch,0,iw);
        Sprite sprite=sprites.get(img);
        if (sprite==null) {
            sprite=new Sprite();
            sprites.put(img,sprite);
            if (sprites.size()>32) sprites.remove(sprites.keySet().iterator().next());
        }
        if (sprite.data==null || !Arrays.equals(sprite.data,0,count,scratch,0,count)) {
            sprite.data=Arrays.copyOf(scratch,count);
            sprite.id=++nextId;
        } else if (image(sprite.id,x+dx,y+dy,w,h,argb)!=0) return true;
        upload(sprite.id,iw,ih,sprite.data);
        return image(sprite.id,x+dx,y+dy,w,h,argb)!=0;
    }

    private static void upload(int id,int w,int h,int[] a) {
        bitmap(id,w,h);
        int i=0,n=w*h;
        for (;i<=n-8;i+=8) pixels(a[i],a[i+1],a[i+2],a[i+3],a[i+4],a[i+5],a[i+6],a[i+7]);
        if (i<n) pixels(a[i],i+1<n?a[i+1]:0,i+2<n?a[i+2]:0,i+3<n?a[i+3]:0,
            i+4<n?a[i+4]:0,i+5<n?a[i+5]:0,i+6<n?a[i+6]:0,0);
    }
}
