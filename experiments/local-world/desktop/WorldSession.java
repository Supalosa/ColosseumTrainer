import java.util.Arrays;
import java.util.Base64;
import java.util.concurrent.ArrayBlockingQueue;
import net.runelite.api.Prayer;
import net.runelite.api.Skill;

/** Browser-local worker bridge. All client state is accessed on the client thread. */
public final class WorldSession {
    private final client game;
    private final ArrayBlockingQueue<byte[]> inbox = new ArrayBlockingQueue<>(256);
    private final ClientActions actions;
    private WorldTransport socket;
    private byte[] lastTick;
    private int tick;
    private int weapon = -1;
    private volatile String status = "waiting";

    WorldSession(client game) { this.game = game; actions = new ClientActions(game); }

    void receive(String base64Frame) {
        if (!inbox.offer(Base64.getDecoder().decode(base64Frame)))
            throw new IllegalStateException("Local server backlog");
    }

    byte[] login() {
        byte[] frame = inbox.remove();
        if (frame.length != 4608) throw new IllegalArgumentException("Invalid player spawn");
        socket = new WorldTransport(game);
        actions.install(client.ad);
        status = "spawned";
        return frame;
    }

    void deliver(jc type, byte[] body) { socket.deliver(type, body); }

    void poll() {
        byte[] frame;
        while ((frame = inbox.poll()) != null) {
            // The variable-sized PLAYER_INFO precedes initial stats (once)
            // and the fixed energy, equipment and run-mode packet bodies.
            int tail = frame.length - 58;
            int end = tail - (tick == 0 ? 22*7 : 0);
            if (end < 115) throw new IllegalArgumentException("Short local tick");
            // StatChanged subscribers (e.g. Agility) expect a local player
            // with a world location when the first skill updates arrive.
            deliver(jc.bx, Arrays.copyOfRange(frame,112,end));
            if (tick == 0) {
                for (int init = end; init < tail; init += 7)
                    deliver(jc.ea, Arrays.copyOfRange(frame,init,init+7));
            }
            // Only dirty containers/stats generate client-side listener events.
            changed(frame,jc.aj,-58,2);  // energy
            changed(frame,jc.en,-56,50); // equipment
            changed(frame,jc.bn,-6,6);   // run mode
            changed(frame,jc.ea,0,7);    // hitpoints
            changed(frame,jc.ea,7,7);    // prayer
            changed(frame,jc.bn,14,6);   // active prayers
            changed(frame,jc.en,20,92);  // inventory
            int equipped = item(94,3);
            if (equipped != weapon) {
                weapon = equipped;
                GameInterfaces.weaponChanged(game,this,weapon);
            }
            deliver(jc.aq, new byte[0]); // Native end-of-tick event for RuneLite.
            tick++;
            lastTick = frame;
            var player = game.getLocalPlayer();
            status = "server="+tick+" packets="+socket.received+" outgoing="+socket.written
                +" hp="+game.getBoostedSkillLevel(Skill.HITPOINTS)+" prayer="+game.getBoostedSkillLevel(Skill.PRAYER)
                +" melee="+game.isPrayerActive(Prayer.PROTECT_FROM_MELEE)+" food="+game.getItemContainer(93).count(385)
                +" player="+player.getName()+" tile="+player.getWorldLocation().getX()+","+player.getWorldLocation().getY()
                +" run="+game.getServerVarpValue(173)+" energy="+game.getEnergy()
                +" weapon="+weapon+" shield="+item(94,5)+" neck="+item(94,2)
                +" slot4="+item(93,4);
        }
    }

    // Negative offsets count back from each frame's end because PLAYER_INFO
    // and the one-time skill block make consecutive frames different sizes.
    private void changed(byte[] frame, jc type, int offset, int length) {
        int start = offset < 0 ? frame.length + offset : offset;
        if (lastTick != null) {
            int prev = offset < 0 ? lastTick.length + offset : offset;
            if (Arrays.equals(frame,start,start+length,lastTick,prev,prev+length)) return;
        }
        deliver(type,Arrays.copyOfRange(frame,start,start+length));
    }

    private int item(int container, int slot) {
        var item = game.getItemContainer(container).getItem(slot);
        return item == null ? -1 : item.getId();
    }

    String command() { return actions.command(); }
    String status() { return status; }
}
