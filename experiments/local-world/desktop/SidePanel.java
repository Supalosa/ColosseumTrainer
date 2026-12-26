import java.awt.Rectangle;
import net.runelite.api.Client;
import net.runelite.api.widgets.Widget;

/** Revision 243 classic resizable inventory backdrop. The client blends
 * 56,200 texels through its general GPU alpha callback on every draw.
 * Pre-tile the unmodified sprite once. Keep the live destination for
 * overhead text, plugin graphics and other non-transparent pixels. */
final class SidePanel {
    private static final int WIDTH=200, HEIGHT=281, TILE=1040;
    private final Client game;
    private Widget replaced;
    private int[] tile, transparent;
    private boolean disabled;
    private boolean nativeReady,unavailable;
    private static final boolean NATIVE=Boolean.getBoolean("fortis.nativeWidgets");
    private static final int[] ids={1040,1175,1176,1174};
    private static final int[] left={20,2,212,0},top={0,10,10,271};
    private static final int[] widths={200,26,26,241},heights={281,261,261,37};
    private final Widget[] widgets=new Widget[4];
    private static native void sprite(int x,int y,int width,int height,int repeat);
    private static native void pixels(int a,int b,int c,int d,int e,int f,int g,int h);
    private static native int queue();
    private static native void reset();

    private boolean upload() {
        for (int i=0;i<ids.length;i++) {
            var images=game.getSprites(game.getIndexSprites(),ids[i],0);
            if (images==null || images.length!=1) return false;
            var image=images[0];
            int w=image.getWidth(),h=image.getHeight();
            if (image.getMaxWidth()!=(i==0?88:widths[i]) || image.getMaxHeight()!=(i==0?60:heights[i]) ||
                    (i==0 && (w!=88 || h!=60))) return false;
            sprite(left[i]+image.getOffsetX(),top[i]+image.getOffsetY(),w,h,i==0?1:0);
            int[] data=java.util.Arrays.copyOf(image.getPixels(),w*h+7);
            for (int j=0;j<w*h;j+=8) pixels(data[j],data[j+1],data[j+2],data[j+3],
                data[j+4],data[j+5],data[j+6],data[j+7]);
        }
        return true;
    }

    private boolean nativePanel(int[] pixels,int stride,int height) {
        int x=stride-241,y=height-308;
        if (x<0 || y<0) return false;
        for (int i=0;i<ids.length;i++) {
            Widget w=game.getWidget(161,38+i);
            if(w==null || w.isHidden() || w.getType()!=5 || w.getSpriteId()!=ids[i] ||
                w.getOpacity()!=(i==0?150:0) || w.getSpriteTiling()!=(i==0) ||
                w.isFlippedVertically() || w.isFlippedHorizontally() || w.getBorderType()!=0 ||
                game.getSpriteOverrides().containsKey(ids[i]) ||
                game.getWidgetSpriteOverrides().containsKey(w.getId())) return false;
            Rectangle r=w.getBounds();
            if(r.x!=x+left[i] || r.y!=y+top[i] || r.width!=widths[i] || r.height!=heights[i]) return false;
            widgets[i]=w;
        }
        // Drawing behind the interface is equivalent only on a clear backdrop.
        // Keep the original painter order for chat/overheads crossing the panel.
        for(int row=y;row<height;row++)
            for(int j=row*stride+x,end=j+241;j<end;j++) if(pixels[j]!=0) return false;
        if(!nativeReady) {
            if(!upload()) { unavailable=true;return false; }
            nativeReady=true;
        }
        if(queue()==0) return false;
        replacing=true;
        for(Widget widget:widgets) widget.setSpriteId(-1);
        return true;
    }

    private boolean replacing;
    void beginFrame() {
        restore();
        if(nativeReady) reset();
    }

    SidePanel(Client game) { this.game=game; }

    void restore() {
        if (replacing) {
            for(int i=0;i<ids.length;i++) if(widgets[i].getSpriteId()==-1) widgets[i].setSpriteId(ids[i]);
            replacing=false;
        }
        if (replaced!=null) {
            if (replaced.getSpriteId()==-1) replaced.setSpriteId(TILE);
            replaced=null;
        }
    }

    void afterChat() {
        if (disabled || replaced!=null || !(game.getDrawCallbacks() instanceof LockedGpu) ||
                !((LockedGpu)game.getDrawCallbacks()).overlaysActive()) return;
        try {
            draw();
        } catch (RuntimeException ex) {
            restore();
            disabled=true;
            System.err.println("[desktop] Using client side panel: "+ex);
        }
    }

    private void draw() {
        if (game.getTopLevelInterfaceId()!=161) return;
        Widget w=game.getWidget(161,38);
        if(w==null || w.getType()!=5 || w.getSpriteId()!=TILE || w.getOpacity()!=150 ||
            !w.getSpriteTiling() || w.isHidden() || w.getBorderType()!=0 ||
            game.getSpriteOverrides().containsKey(TILE) ||
            game.getWidgetSpriteOverrides().containsKey(w.getId())) return;
        var buffer=game.getBufferProvider();
        int stride=buffer.getWidth();
        Rectangle r=w.getBounds();
        if(r.width!=WIDTH || r.height!=HEIGHT || r.x!=stride-221 || r.y!=buffer.getHeight()-308 ||
            r.x<0 || r.y<0 || !w.getParent().getBounds().contains(r)) return;
        if(NATIVE && !unavailable && nativePanel(buffer.getPixels(),stride,buffer.getHeight())) return;
        if(tile==null) {
            var sprites=game.getSprites(game.getIndexSprites(),TILE,0);
            if(sprites==null || sprites.length!=1) return;
            var s=sprites[0];
            if(s.getWidth()!=88 || s.getHeight()!=60 || s.getMaxWidth()!=88 || s.getMaxHeight()!=60) return;
            int[] src=s.getPixels();
            for(int c:src) if(c==0) { disabled=true;return; }
            tile=new int[WIDTH*HEIGHT];
            transparent=new int[tile.length];
            for(int i=0;i<tile.length;i++) {
                int c=src[(i/WIDTH%60)*88+i%WIDTH%88];
                tile[i]=c;
                transparent[i]=blend(c,0);
            }
        }
        // Interface 162 finishes immediately before the side menu. Its first
        // layer callback restores the sprite before plugin dispatch.
        int[] pixels=buffer.getPixels();
        replaced=w;
        w.setSpriteId(-1);
        for(int y=0,i=0;y<HEIGHT;y++){
            int pos=(r.y+y)*stride+r.x;
            for(int x=0;x<WIDTH;x++,i++) {
                int dst=pixels[pos+x];
                pixels[pos+x]=dst==0 ? transparent[i] : blend(tile[i],dst);
            }
        }
    }

    // zw.aj and client.ma use different denominators for colour and alpha.
    private static int blend(int src,int dst) {
        int rb=((src&0xff00ff)*106+(dst&0xff00ff)*150)&0xff00ff00;
        int g=((src&0xff00)*106+(dst&0xff00)*150)&0xff0000;
        int alpha=106+(((dst>>>24)*149*32897)>>>23);
        return (alpha<<24)|((rb|g)>>>8);
    }
}
