/** Exercise the same revision 243 widget fields that the client draws. */
final class CheckChatPanel {
    public static void main(String[] args) {
        ChatPanel panel=new ChatPanel(null);
        lw parent=new lw();
        net.runelite.api.widgets.Widget widget=parent;
        lw[] children=parent.ga=new lw[2000];
        for (int i=0;i<children.length;i++) {
            lw child=children[i]=new lw();
            child.bt=child.cb=true;
        }
        panel.skipHidden(parent);
        if (widget.getChildren()==null || widget.getChildren().length!=0)
            throw new AssertionError("Hidden message list should still dispatch drawLayer");
        panel.restore();
        if (widget.getChildren()!=children) throw new AssertionError("Children were not restored");
        for (int i:new int[]{0,499,500,999,1999}) {
            children[i].cb=false;
            panel.skipHidden(parent);
            if (widget.getChildren()!=children) throw new AssertionError("Visible message skipped at "+i);
            children[i].cb=true;
            children[i].bt=false;
            panel.skipHidden(parent);
            if (widget.getChildren()!=children) throw new AssertionError("Legacy widget skipped at "+i);
            children[i].bt=true;
        }
        panel.skipHidden(parent);
        lw[] replacement=parent.ga=new lw[1];
        panel.restore();
        if (widget.getChildren()!=replacement) throw new AssertionError("Replaced widget list overwritten");
        System.out.println("Chat visibility, legacy widgets and callback restoration passed");
    }
}
