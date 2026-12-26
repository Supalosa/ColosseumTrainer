import net.runelite.api.Client;
import net.runelite.api.widgets.Widget;

/** Resizable classic chat in revision 243. Keep the widget tree live for
 * scripts, input and overlays. Only the draw between two hooks is shortened. */
final class ChatPanel {
    private static final int WIDTH=519,HEIGHT=142,SPRITE=1017;
    private static final int FILTERS=(162<<16)|1, BACKGROUND=(162<<16)|37;
    private static final lw[] EMPTY=new lw[0];
    private final Client game;
    private Widget backdrop;
    private int[] opaque;
    private lw messages;
    private lw[] saved;
    private boolean disabled;

    ChatPanel(Client game) { this.game=game; }

    void restore() {
        if (backdrop!=null) {
            if (backdrop.getSpriteId()==-1) backdrop.setSpriteId(SPRITE);
            backdrop=null;
        }
        if (messages!=null) {
            if (messages.ga==EMPTY) messages.ga=saved;
            messages=null;
            saved=null;
        }
    }

    void afterLayer(int id) {
        if (disabled || (id!=FILTERS && id!=BACKGROUND) ||
            game.getTopLevelInterfaceId()!=161 || game.getDraggedWidget()!=null ||
            !(game.getDrawCallbacks() instanceof LockedGpu) ||
            !((LockedGpu)game.getDrawCallbacks()).overlaysActive()) return;
        try {
            if (id==FILTERS) background();
            else {
                lw parent=(lw)game.getWidget(162,59);
                if (parent!=null && !parent.isHidden()) skipHidden(parent);
            }
        } catch (RuntimeException e) {
            restore();
            disabled=true;
            System.err.println("[desktop] Using client chat panel: "+e);
        }
    }

    void skipHidden(lw parent) {
        // A non-null empty array keeps gh.po's drawLayer dispatch intact.
        // Restore the original before any plugin sees the callback.
        if (parent.ga==null || parent.ga.length<500) return;
        // wx.am checks cb (hidden) only for bt (IF3) widgets.
        for (lw child:parent.ga)
            if (child!=null && (!child.bt || !child.cb)) return;
        messages=parent;
        saved=parent.ga;
        parent.ga=EMPTY;
    }

    private void background() {
        Widget parent=game.getWidget(162,37);
        if (parent==null || parent.isHidden() || parent.getScrollX()!=0 || parent.getScrollY()!=0 ||
            parent.getRelativeX()!=0 || parent.getRelativeY()!=0) return;
        Widget[] children=parent.getChildren();
        if (children==null || children.length!=1) return;
        Widget w=children[0];
        // dk and dt hold sprite rotation and shadow in this revision.
        if (!(w instanceof lw) || ((lw)w).dk!=0 || ((lw)w).dt!=0 ||
            w.getRelativeX()!=0 || w.getRelativeY()!=0 || w.isSelfHidden() ||
            !w.isIf3() || w.getType()!=5 || w.getContentType()!=0 ||
            w.getSpriteId()!=SPRITE || w.getItemId()!=-1 || w.getOpacity()!=0 ||
            w.getSpriteTiling() || w.isFlippedHorizontally() || w.isFlippedVertically() ||
            w.getBorderType()!=0 || game.getSpriteOverrides().containsKey(SPRITE) ||
            game.getWidgetSpriteOverrides().containsKey(w.getId())) return;
        Widget box=game.getWidget(162,34);
        if (box==null || box.getScrollX()!=0 || box.getScrollY()!=0) return;
        var buffer=game.getBufferProvider();
        int stride=buffer.getWidth(),y=buffer.getHeight()-23-HEIGHT;
        var r=w.getBounds();
        if (stride<WIDTH || y<0 || r.x!=0 || r.y!=y || r.width!=WIDTH || r.height!=HEIGHT ||
            !parent.getBounds().equals(r) || !box.getBounds().equals(r)) return;
        if (opaque==null) {
            var sprites=game.getSprites(game.getIndexSprites(),SPRITE,0);
            if (sprites==null || sprites.length!=1) return;
            var sprite=sprites[0];
            if (sprite.getWidth()!=WIDTH || sprite.getHeight()!=HEIGHT ||
                sprite.getMaxWidth()!=WIDTH || sprite.getMaxHeight()!=HEIGHT) return;
            int[] pixels=sprite.getPixels().clone();
            for (int i=0;i<pixels.length;i++) {
                if (pixels[i]==0) return;
                pixels[i]|=0xff000000;
            }
            opaque=pixels;
        }
        backdrop=w;
        w.setSpriteId(-1);
        int[] dst=buffer.getPixels();
        // Many short arraycopy calls cross the WasmGC runtime boundary.
        // A direct opaque copy stays inside the compiled drawing loop.
        int[] src=opaque;
        for (int row=0,j=0;row<HEIGHT;row++) {
            int pos=(y+row)*stride;
            for (int end=pos+WIDTH;pos<end;) dst[pos++]=src[j++];
        }
    }
}
