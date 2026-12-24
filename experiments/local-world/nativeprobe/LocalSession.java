import java.util.Arrays;
import java.util.BitSet;
import java.util.Base64;
import java.util.concurrent.ArrayBlockingQueue;
import net.runelite.api.Prayer;
import net.runelite.api.Skill;

/** The only login path used by the offline native page. */
final class LocalSession {
    private final ArrayBlockingQueue<byte[]> inbox = new ArrayBlockingQueue<>(64);
    private final client game;
    private LocalTransport socket;
    private int tick;
    private volatile String status = "waiting";

    LocalSession(client game) { this.game=game; }

    void receive(String envelope) {
        byte[] frame = Base64.getDecoder().decode(envelope);
        if (!inbox.offer(frame)) throw new IllegalStateException("Local server backlog");
    }

    void login(cu world) throws Exception {
        byte[] first = inbox.remove();
        if (first.length != 4608) throw new IllegalArgumentException("Invalid local spawn");
        socket = new LocalTransport();
        // The normal cache bootstrap populates varp storage and RuneLite's
        // varbit indexes. Load the single definition needed by this world.
        // sb and sc have invalid enclosing-class metadata for javac in
        // this build, hence the two reflective archive/array assignments.
        pl.aq = new vi(false,false) {
            public byte[] br(int group,int file,byte unused) { return CacheSource.data(2,group,file); }
        };
        Class.forName("sb").getDeclaredField("aq").set(null,pl.aq);
        lq.az = new int[84];
        lq.af = new boolean[84];
        Class.forName("sc").getDeclaredField("an").set(null,new int[84]);
        world.aq.lr = new BitSet();
        int id = Prayer.PROTECT_FROM_MELEE.getVarbit();
        var def = game.getVarbit(id);
        client.pd = new int[]{def.getIndex()<<16 | id};
        client.yz = new int[id+1];
        client.yz[id] = def.getIndex()<<16 | def.getMostSignificantBit()<<8 | def.getLeastSignificantBit();
        client.nc(-1);
        ps.kd = new sj(jw.kk);
        az.ke = new aar(ps.kd);
        client.dz = 1756482021; // local player slot 1
        client.dr = new cg();
        xi login = new xi(first.length);
        System.arraycopy(first,0,login.ah,0,first.length);
        client.dr.az(login,(byte)44);
        cg.zc(client.dr,world,(byte)-14);
        if (cd.rz==null) throw new IllegalStateException("Missing local player");
    }

    void drain(java.util.function.IntConsumer onTick) {
        byte[] b;
        // Ordered deltas must all be consumed, even after a slow frame.
        while ((b=inbox.poll())!=null) {
            if (b.length!=115) throw new IllegalArgumentException("Invalid local tick");
            socket.deliver(game,jc.ea,Arrays.copyOfRange(b,0,7));
            socket.deliver(game,jc.ea,Arrays.copyOfRange(b,7,14));
            socket.deliver(game,jc.bn,Arrays.copyOfRange(b,14,20));
            socket.deliver(game,jc.en,Arrays.copyOfRange(b,20,112));
            socket.deliver(game,jc.bx,Arrays.copyOfRange(b,112,115));
            onTick.accept(++tick);
            status = "server="+tick+" packets="+socket.received+" hp="+game.getBoostedSkillLevel(Skill.HITPOINTS)
                +" prayer="+game.getBoostedSkillLevel(Skill.PRAYER)+" melee="+game.isPrayerActive(Prayer.PROTECT_FROM_MELEE)
                +" food="+game.getItemContainer(93).count(385);
        }
    }

    String status() {return status;}
}
