import java.io.BufferedReader;
import java.io.InputStreamReader;
import lab.Bridge;
import net.runelite.api.Prayer;
import net.runelite.api.Skill;

public final class SessionCheck {
    public static void main(String[] args) {
        try {
            verify();
            System.out.println("Native login, 100 packet reads, stat, prayer, inventory and eight walk directions passed");
            System.exit(0);
        } catch (Throwable ex) {
            ex.printStackTrace();
            System.exit(1);
        }
    }

    private static void verify() throws Exception {
        var bridge = new Bridge();
        var game = (client)bridge.client();
        game.yn = Thread.currentThread();
        new Engine(bridge,800,600,()->{},()->{});
        jw.kk = new cf();
        var world = gd.dt = jr.mt = new cu(0,104,104,25,eo.az);
        world.al = 1776 * -1851725689;
        world.ak = 3056 * 1941151877;
        var input = new BufferedReader(new InputStreamReader(System.in));
        var session = new LocalSession(game);
        session.receive(input.readLine());
        session.login(world);
        int[][] path = {{2,-6},{3,-7},{3,-8},{2,-9},{1,-9},{0,-8},{0,-7},{1,-6}};
        for (int tick=1;tick<=20;tick++) {
            session.receive(input.readLine());
            session.drain(game::setTickCount);
            require(game.getTickCount()==tick);
            require(game.getBoostedSkillLevel(Skill.HITPOINTS)==(tick==2?87:99));
            require(game.getItemContainer(93).count(385)==(tick<3?4:3));
            require(game.isPrayerActive(Prayer.PROTECT_FROM_MELEE)==(tick>=2 && tick<12));
            int[] tile=tick<=12 ? new int[]{1,-6} : path[tick-13];
            require(cd.rz.dc[0]==46+tile[0] && cd.rz.dw[0]==52-tile[1]);
            for (int i=0;i<60;i++) {
                client.dn += -1597855015;
                av.bi(world,cd.rz,1,-1838384275);
                ci.tp(cd.rz,1f);
            }
            var pos=game.getLocalPlayer().getLocalLocation();
            require(pos.getX()==cd.rz.dc[0]*128+64 && pos.getY()==cd.rz.dw[0]*128+64);
        }
        require(game.getBoostedSkillLevel(Skill.PRAYER)<99);
        require(input.readLine()==null && session.status().contains("packets=100 "));
    }
    private static void require(boolean ok) { if (!ok) throw new AssertionError(); }
}
