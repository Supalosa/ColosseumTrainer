import java.awt.*;
import java.awt.image.*;
import java.util.Arrays;

// Run from desktop with javac --release 11 -d /tmp PolygonGraphics.java tools/CheckPolygonGraphics.java
// then java -Djava.awt.headless=true -cp /tmp CheckPolygonGraphics
final class CheckPolygonGraphics {
    private static void largeOutlines() {
        int width=640, height=480;
        BufferedImage stock = new BufferedImage(width,height,BufferedImage.TYPE_INT_ARGB);
        BufferedImage cached = new BufferedImage(width,height,BufferedImage.TYPE_INT_ARGB);
        int[] expected = ((DataBufferInt)stock.getRaster().getDataBuffer()).getData();
        int[] actual = ((DataBufferInt)cached.getRaster().getDataBuffer()).getData();
        Graphics2D original = stock.createGraphics();
        PolygonGraphics optimized = new PolygonGraphics(cached.createGraphics(),actual,width,height);
        Polygon tile = new Polygon(new int[]{50,300,490,190},new int[]{130,50,240,360},4);
        for (int frame=0;frame<60;frame++) {
            Arrays.fill(actual,0);
            Arrays.fill(expected,0);
            optimized.begin();
            optimized.tiles=true;
            if (frame<30) tile.translate(1,0);
            // Scenery moving behind the empty center must survive replay.
            if ((frame>30 && frame<44) || frame>=45) actual[200*width+220+frame]=expected[200*width+220+frame]=0xff8899aa;
            // A change under an opaque outline must invalidate its old pixels.
            if (frame==44) actual[130*width+80]=expected[130*width+80]=0xff556677;
            for (Graphics2D g : new Graphics2D[]{original,optimized}) {
                g.setClip(0,0,width,height);
                g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
                g.setStroke(new BasicStroke(2));
                g.setColor(Color.CYAN);
                g.draw(tile);
            }
            if (!Arrays.equals(actual,expected)) throw new AssertionError("Outline "+frame);
            if (frame<30 && optimized.changed!=1) throw new AssertionError("Moving tile copied");
            if (frame==44 && optimized.background!=1) throw new AssertionError("Stale background");
            if (frame==36 && optimized.hits!=1) throw new AssertionError("Large outline missed");
        }
        original.dispose();
        optimized.dispose();
    }

    private static void minimapDots() {
        int size=32;
        BufferedImage stock=new BufferedImage(size,size,BufferedImage.TYPE_INT_ARGB);
        BufferedImage cached=new BufferedImage(size,size,BufferedImage.TYPE_INT_ARGB);
        int[] expected=((DataBufferInt)stock.getRaster().getDataBuffer()).getData();
        int[] actual=((DataBufferInt)cached.getRaster().getDataBuffer()).getData();
        Graphics2D original=stock.createGraphics();
        PolygonGraphics optimized=new PolygonGraphics(cached.createGraphics(),actual,size,size);
        optimized.cacheDots=true;
        java.util.Random random=new java.util.Random(243);
        for (int i=0;i<200;i++) {
            for (int j=0;j<actual.length;j++) actual[j]=expected[j]=random.nextInt();
            Color color=i<100 ? Color.CYAN : new Color(random.nextInt());
            int x=i%27, y=(i*7)%27;
            for (Graphics2D g:new Graphics2D[]{original,optimized}) {
                g.setClip(3,3,24,24);
                g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
                g.setColor(Color.BLACK);
                g.fillOval(x,y+1,4,4);
                g.setColor(color);
                g.fillOval(x,y,4,4);
            }
            if (!Arrays.equals(expected,actual)) throw new AssertionError("Minimap dot "+i);
        }
        original.dispose();
        optimized.dispose();
        System.out.println("200 minimap dots matched with moving backgrounds, clipping and colour changes");
    }

    public static void main(String[] args) {
        minimapDots();
        largeOutlines();
        BufferedImage stock = new BufferedImage(256,256,BufferedImage.TYPE_INT_ARGB);
        BufferedImage cached = new BufferedImage(256,256,BufferedImage.TYPE_INT_ARGB);
        int[] expected = ((DataBufferInt)stock.getRaster().getDataBuffer()).getData();
        int[] actual = ((DataBufferInt)cached.getRaster().getDataBuffer()).getData();
        Graphics2D original = stock.createGraphics();
        PolygonGraphics optimized = new PolygonGraphics(cached.createGraphics(),actual,256,256);
        int hits = 0;
        for (int frame=0; frame<100; frame++) {
            optimized.begin();
            optimized.tiles = true;
            Arrays.fill(actual,0);
            Arrays.fill(expected,0);
            if (frame%5==0) actual[55*256+60]=expected[55*256+60]=0xff454545;
            for (Graphics2D g : new Graphics2D[]{original,optimized}) {
                g.setClip(10,10,230-frame/10,220);
                g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
                g.setStroke(new BasicStroke(1+frame/25));
                for (int i=0; i<5; i++) {
                    Polygon p = new Polygon(new int[]{0,60,95,38},new int[]{25,0,50,84},4);
                    p.translate(i*40+frame/8,25*i);
                    g.setColor(new Color(frame/20,205,200,215));
                    g.draw(p);
                    g.setColor(new Color(255,0,0,i==0?0:70));
                    g.fill(p);
                }
            }
            if (!Arrays.equals(expected,actual)) throw new AssertionError("Frame "+frame);
            hits += optimized.hits;
        }
        if (hits == 0) throw new AssertionError("No cache hits");
        System.out.println("60 large outlines and 100 overlapping frames matched, "+hits+" reused polygon draws");
    }
}
