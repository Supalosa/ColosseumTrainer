import java.util.ArrayList;
import java.util.List;
import net.runelite.api.widgets.JavaScriptCallback;
import net.runelite.api.widgets.Widget;

/** Dynamic children of the current viewport. Input and drawing use the client's
 * widget system, including native menu options and mouse-over events. */
final class WaveControls {
    private static final int RECT = 3, TEXT = 4, PLAIN = 495, BOLD = 496;
    private static final String[] LINEUPS = {
        "", "Shaman", "Shaman, Javelin", "Shaman, 2x Javelin", "Shaman, Manticore",
        "Shaman, Javelin, Manticore", "Shaman, 2x Javelin, Manticore",
        "Javelin, Manticore, Shockwave", "2x Javelin, Manticore, Shockwave",
        "Javelin, 2x Manticore", "2x Javelin, 2x Manticore", "Javelin, 2x Manticore, Shockwave", "Sol Heredit"
    };
    private final Widget parent, title, label, lineup, south, aggressive, action, reset, timer;
    private final List<Widget> panel = new ArrayList<>(), hud = new ArrayList<>();
    private final List<Widget> formation = new ArrayList<>();
    private final Widget hint, bossHealth;
    private int selected, current, lastTick = -1;
    private final boolean resizable;
    private boolean covered;
    private boolean forceSouth, aggro = true;
    private String phase = "";

    WaveControls(client game, ClientActions actions, int wave, GameInterfaces.Layout layout, WaveControls previous) {
        parent = game.getWidget(layout.root,layout.hud);
        resizable = layout != GameInterfaces.Layout.FIXED_MODE;
        if (previous != null) {
            previous.cover(true);
            forceSouth = previous.forceSouth;
            aggro = previous.aggro;
        }
        selected = wave == 0 ? 10 : wave;
        // Keep combat controls along the edges of the 512x334 game viewport.
        timer = text(hud,6,301,166,24,BOLD,0xffffff);
        reset = button(hud,397,299,106,26,"Reset wave",() -> actions.wave(selected,forceSouth,aggro,true));

        rect(panel,109,65,294,204,0x120b07).setNoClickThrough(true);
        rect(panel,110,66,292,202,0xa3875c);
        rect(panel,112,68,288,198,0x241c16);
        rect(panel,114,70,284,194,0x453b30);
        title = text(panel,118,73,276,24,BOLD,0xff981f);
        rect(panel,126,99,260,1,0x201912);
        rect(panel,126,100,260,1,0x746247);
        button(panel,128,109,30,25,"<lt>",() -> select(-1)).setAction(0,"Previous wave");
        label = text(panel,159,109,194,25,BOLD,0xffcf70);
        button(panel,354,109,30,25,"<gt>",() -> select(1)).setAction(0,"Next wave");
        lineup = text(panel,118,135,276,20,PLAIN,0xffffff);
        int firstToggle = panel.size();
        south = toggle(161,"Force double south",() -> forceSouth = !forceSouth);
        aggressive = toggle(188,"Aggressive NPCs on wave start",() -> aggro = !aggro);
        formation.addAll(panel.subList(firstToggle,panel.size()));
        hint = text(panel,119,160,274,52,PLAIN,0xffcf70)
            .setText("Dodge the spear and shield.<br>Click the called slot in Worn Equipment.");
        bossHealth = text(hud,156,301,200,24,BOLD,0xffcf70);
        action = button(panel,182,222,148,30,"Start",() -> actions.wave(selected,forceSouth,aggro,false));
        if (previous == null) update(wave,"waiting",0);
        else {
            update(wave,previous.phase,previous.lastTick);
            selected = previous.selected;
            refresh();
        }
    }

    private void select(int delta) {
        selected = 1 + Math.floorMod(selected-1+delta,LINEUPS.length-1);
        refresh();
    }

    void cover(boolean settings) {
        covered = settings;
        visibility();
    }

    private void visibility() {
        boolean open = current != 0 && !"active".equals(phase) && !"countdown".equals(phase);
        for (Widget widget : panel) widget.setHidden(covered || !open);
        for (Widget widget : hud) widget.setHidden(covered || open);
        bossHealth.setHidden(covered || open || current!=12 || !"active".equals(phase));
        for (Widget widget : formation) widget.setHidden(covered || !open || selected==12);
        hint.setHidden(covered || !open || selected!=12);
        timer.setHidden(covered || open || current == 0);
    }

    void update(int wave,String state,int ticks) {
        if (current != wave || !phase.equals(state)) {
            current = wave;
            phase = state;
            boolean dead = "dead".equals(phase), cleared = "cleared".equals(phase);
            if (cleared && wave < LINEUPS.length-1) selected = wave+1;
            visibility();
            title.setText(dead ? "Defeated on wave "+wave : cleared ? "Wave "+wave+" cleared" : "Secret double south trainer");
            reset.setText(wave == 0 ? "Waves" : "Reset wave");
            reset.setAction(0,reset.getText());
            refresh();
            lastTick = -1;
        }
        if (lastTick != ticks) {
            int tenths = ticks*6;
            int seconds = tenths/10%60;
            timer.setText("countdown".equals(phase) ? "Wave "+wave+" starting..." :
                "Wave "+wave+"   "+tenths/600+":"+(seconds<10 ? "0" : "")+seconds+"."+tenths%10);
            lastTick = ticks;
        }
    }

    void bossHealth(int hp) {
        bossHealth.setText("Sol Heredit   "+hp+" / 1500");
    }

    private void refresh() {
        visibility();
        label.setText("Wave "+selected);
        lineup.setText(LINEUPS[selected]);
        south.setText(forceSouth ? "<col=99ff66>X</col>" : "");
        aggressive.setText(aggro ? "<col=99ff66>X</col>" : "");
        String verb = selected == current && "dead".equals(phase) ? "Retry" : "Start";
        action.setText(verb);
        action.setAction(0,verb+" wave "+selected);
    }

    // Anchor the setup panel to the HUD centre and combat controls to its
    // bottom corners. Client widget alignment follows subsequent window drags.
    private Widget child(List<Widget> group,int type,int x,int y,int w,int h) {
        Widget child = parent.createChild(-1,type).setSize(w,h);
        if (!resizable) return child.setPos(x,y);
        if (group == hud && x+w/2==256) return child.setPos(0,334-y-h,1,2);
        if (group == panel) return child.setPos(x+w/2-256,y+h/2-167,1,1);
        return child.setPos(x<256 ? x : 512-x-w,334-y-h,x<256 ? 0 : 2,2);
    }

    private Widget rect(List<Widget> group,int x,int y,int w,int h,int color) {
        Widget child = child(group,RECT,x,y,w,h)
                .setFilled(true).setTextColor(color);
        group.add(child);
        child.revalidate();
        return child;
    }

    private Widget text(List<Widget> group,int x,int y,int w,int h,int font,int color) {
        Widget child = child(group,TEXT,x,y,w,h)
                .setFontId(font).setTextShadowed(true).setTextColor(color)
                .setXTextAlignment(1).setYTextAlignment(1);
        group.add(child);
        child.revalidate();
        return child;
    }

    private void bind(Widget widget,String option,Runnable click,Widget face,int base) {
        widget.setAction(0,option);
        widget.setHasListener(true);
        widget.setNoClickThrough(true);
        widget.setOnOpListener((JavaScriptCallback) event -> click.run());
        widget.setOnMouseOverListener((JavaScriptCallback) event -> face.setTextColor(0x81542e));
        widget.setOnMouseLeaveListener((JavaScriptCallback) event -> face.setTextColor(base));
    }

    private Widget toggle(int y,String name,Runnable click) {
        rect(panel,139,y,19,19,0x987c52);
        Widget face = rect(panel,140,y+1,17,17,0x231e18);
        Widget check = text(panel,139,y,19,19,BOLD,0xffffff);
        Widget option = text(panel,166,y-2,216,23,PLAIN,0xffffff).setXTextAlignment(0).setText(name);
        Runnable toggle = () -> { click.run(); refresh(); };
        bind(check,name,toggle,face,0x231e18);
        bind(option,name,toggle,face,0x231e18);
        return check;
    }

    private Widget button(List<Widget> group,int x,int y,int w,int h,String value,Runnable click) {
        rect(group,x,y,w,h,0x190e09);
        rect(group,x+1,y+1,w-2,h-2,0x937647);
        Widget face = rect(group,x+2,y+3,w-4,h-5,0x574332);
        Widget button = text(group,x,y,w,h,BOLD,0xff981f).setText(value);
        bind(button,value,click,face,0x574332);
        return button;
    }
}
