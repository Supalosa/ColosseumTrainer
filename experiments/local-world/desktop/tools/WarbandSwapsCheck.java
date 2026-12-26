import java.lang.reflect.Proxy;
import java.util.Arrays;
import net.runelite.api.MenuEntry;
import net.runelite.api.NPC;

/** Exercise the RuneLite menu's bottom-to-top order without starting CheerpJ. */
public final class WarbandSwapsCheck {
    static MenuEntry entry(int id) {
        var loader = WarbandSwapsCheck.class.getClassLoader();
        NPC npc = (NPC)Proxy.newProxyInstance(loader,new Class[]{NPC.class},(object,method,args) -> id);
        return (MenuEntry)Proxy.newProxyInstance(loader,new Class[]{MenuEntry.class},(object,method,args) -> {
            switch (method.getName()) {
                case "getNpc": return npc;
                case "getOption": return id == 0 ? "Walk here" : "Attack";
                case "isDeprioritized": return false;
                default: throw new AssertionError(method);
            }
        });
    }

    public static void main(String[] args) {
        var berserker = entry(12816);
        var seer = entry(12815);
        var archer = entry(12814);
        var walk = entry(0);
        var entries = new MenuEntry[]{berserker,walk,seer,archer};
        int first = WarbandSwaps.priority("attack, *warband seer*\nattack, *warband berserker*");
        if (first!=12816 || !WarbandSwaps.reorder(entries,first) ||
            !Arrays.equals(entries,new MenuEntry[]{archer,walk,seer,berserker})) throw new AssertionError();
        if (WarbandSwaps.reorder(entries,first)) throw new AssertionError();
        int reversed = WarbandSwaps.priority("attack, *warband berserker*\nattack, *warband seer*");
        if (reversed!=12815 || !WarbandSwaps.reorder(entries,reversed) ||
            !Arrays.equals(entries,new MenuEntry[]{archer,walk,berserker,seer})) throw new AssertionError();
        if (WarbandSwaps.priority("other rules")!=0) throw new AssertionError();
        System.out.println("Warband swap priority passed");
    }
}
