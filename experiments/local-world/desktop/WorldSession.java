import java.nio.ByteBuffer;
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
    private final NpcPackets npcs = new NpcPackets();
    private static final String[] PHASES = {"waiting","countdown","active","cleared","dead"};
    private WaveControls controls;
    private int currentWave;
    private final GearPreload gear = new GearPreload();
    void openControls() {
        controls = new WaveControls(game,actions,currentWave,layout,controls);
        controls.cover(settingsOpen);
    }
    private static final int[] COMBAT_SKILLS = {0,1,2,4,6};
    private final int[] levels = {99,99,99,99,99};
    private WorldTransport socket;
    private byte[] lastTick;
    private int tick;
    private GameInterfaces.Layout layout = GameInterfaces.Layout.FIXED_MODE;
    private boolean settingsOpen;
    private static final int EFFECT_BYTES = 14;
    private int weapon = -1;
    private volatile String status = "waiting";

    final RendererProbe probe;
    WorldSession(client game) {
        this.game = game;
        actions = new ClientActions(game);
        probe = Boolean.getBoolean("fortis.probe") ? new RendererProbe(game) : null;
    }

    void receive(String base64Frame) {
        if (!inbox.offer(Base64.getDecoder().decode(base64Frame)))
            throw new IllegalStateException("Local server backlog");
    }

    byte[] login() {
        byte[] frame = inbox.remove();
        if (frame.length != 4608) throw new IllegalArgumentException("Invalid player spawn");
        socket = new WorldTransport(game);
        actions.install(client.ad);
        byte[] initial = inbox.peek();
        if (initial != null) {
            // Login has no NPCs, projectiles or sounds.
            gear.request(game,initial,20);
            gear.request(game,initial,initial.length-11-EFFECT_BYTES-56);
            gear.poll(game);
        }
        status = "spawned";
        return frame;
    }

    void deliver(jc type, byte[] body) { socket.deliver(type, body); }

    void poll() {
        gear.poll(game);
        npcs.maintainCharges(game);
        // Handle the request after the widget script and packet writer return.
        if (layout != actions.layout()) {
            actions.layout().apply(game,this,layout,settingsOpen);
            layout = actions.layout();
            if (controls != null) openControls();
        }
        if (settingsOpen != actions.settingsOpen()) {
            settingsOpen = actions.settingsOpen();
            GameInterfaces.sync(game,this,layout,settingsOpen);
            if (controls != null) controls.cover(settingsOpen);
        }
        byte[] frame;
        while ((frame = inbox.poll()) != null) {
            // Worker footer: fixed records per NPC, then wave, phase and count.
            int footer = frame.length - 3;
            int wave = currentWave = frame[footer] & 255;
            String phase = PHASES[frame[footer+1] & 255];
            int count = frame[footer+2] & 255;
            int offset = footer - NpcPackets.RECORD_SIZE * count;
            byte[] snapshot = frame;
            int projectiles = frame[offset-1] & 255;
            int graphics = offset-1-18*projectiles;
            int timer = (frame[graphics-2]&255)*256 + (frame[graphics-1]&255);
            int trailer = graphics-7-EFFECT_BYTES;
            ByteBuffer effects = ByteBuffer.wrap(snapshot);
            int soundCount = effects.getChar(trailer);
            int soundStart = trailer-4*soundCount;
            frame = Arrays.copyOf(frame,soundStart);
            // The variable-sized PLAYER_INFO precedes initial stats (once)
            // and the fixed energy, equipment and run-mode packet bodies.
            int tail = frame.length - 58;
            int end = tail - (tick == 0 ? 22*7 : 0);
            if (end < 115) throw new IllegalArgumentException("Short local tick");
            // StatChanged subscribers (e.g. Agility) expect a local player
            // with a world location when the first skill updates arrive.
            deliver(jc.bx, Arrays.copyOfRange(frame,112,end));
            npcs.update(this,game,snapshot,offset,count);
            int spot = effects.getChar(trailer+12);
            if (spot != 65535) game.getLocalPlayer().createSpotAnim(0,spot,0,0);
            for (int i=soundStart; i<trailer; i+=4)
                game.playSoundEffect(effects.getChar(i),0,0,0,effects.getChar(i+2));
            int combat = effects.getChar(trailer+2), range = effects.getChar(trailer+4);
            int surge = effects.getChar(trailer+6), flags = effects.getChar(trailer+10);
            GameInterfaces.bits(game,this,8429,combat,8430,combat,8431,combat,13663,combat,
                8432,range,16270,surge,4103,(flags >> 1) & 1);
            GameInterfaces.changedVarp(game,this,300,effects.getChar(trailer+8)*10);
            GameInterfaces.changedVarp(game,this,301,flags & 1);
            ProjectilePackets.send(this,game,snapshot,graphics,projectiles);
            if (controls != null) controls.update(wave,phase,timer);
            if (tick == 0) {
                for (int init = end; init < tail; init += 7)
                    deliver(jc.ea, Arrays.copyOfRange(frame,init,init+7));
            }
            // The trainer applies starting boosts and resolves potion effects.
            for (int i=0; i<COMBAT_SKILLS.length; i++) {
                int level = snapshot[graphics-7+i] & 255;
                if (level == levels[i]) continue;
                levels[i] = level;
                deliver(jc.ea,new byte[]{(byte)191,(byte)227,(byte)198,0,(byte)227,
                    (byte)-COMBAT_SKILLS[i],(byte)-level});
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
            if (probe != null) probe.update("active".equals(phase));
            if (FrameTiming.INSTANCE != null) FrameTiming.INSTANCE.active("active".equals(phase) && count > 0);
            tick++;
            lastTick = frame;
            var player = game.getLocalPlayer();
            status = "server="+tick+" packets="+socket.received+" outgoing="+socket.written
                +" hp="+game.getBoostedSkillLevel(Skill.HITPOINTS)+" prayer="+game.getBoostedSkillLevel(Skill.PRAYER)
                +" melee="+game.isPrayerActive(Prayer.PROTECT_FROM_MELEE)+" food="+game.getItemContainer(93).count(385)
                +" player="+player.getName()+" tile="+player.getWorldLocation().getX()+","+player.getWorldLocation().getY()
                +" run="+game.getServerVarpValue(173)+" energy="+game.getEnergy()
                +" weapon="+weapon+" shield="+item(94,5)+" neck="+item(94,2)
                +" slot4="+item(93,4)
                +" wave="+wave+" phase="+phase+" animation="+player.getAnimation()
                +" target="+(player.getInteracting() instanceof net.runelite.api.NPC
                    ? ((net.runelite.api.NPC)player.getInteracting()).getIndex() : -1)
                +" gearPending="+gear.remaining()+" controls="+(controls != null)
                +" boost="+game.getBoostedSkillLevel(Skill.ATTACK)
                +" tab="+game.getVarcIntValue(171)+npcStatus()
                +" options="+(settingsOpen && game.getWidget(134,4) != null && !game.getWidget(134,4).isHidden())
                +" quick="+game.getServerVarbitValue(4103)+" spec="+game.getServerVarpValue(300)
                +" divine="+game.getServerVarbitValue(13663)+" rangeTimer="+game.getServerVarbitValue(8432)
                +" surge="+game.getServerVarbitValue(16270)
                +" sfx="+game.getPreferences().getSoundEffectVolume()
                +" resized="+game.isResized()+" stones="+game.getServerVarbitValue(4607)
                +" viewport="+game.getViewportWidth()+"x"+game.getViewportHeight();
        }
    }

    // Inspect the client's decoded actors, independently of the worker snapshot.
    private String npcStatus() {
        StringBuilder ids = new StringBuilder();
        int count = 0;
        for (var npc : game.getTopLevelWorldView().npcs()) {
            if (count++ != 0) ids.append(',');
            ids.append(npc.getId()).append('/').append(npc.getAnimation()).append('/').append(npc.getHealthRatio());
        }
        return " npcs="+count+" actors="+ids;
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
        if (type == jc.en) gear.observe(game,offset == 20 ? 93 : 94);
    }

    private int item(int container, int slot) {
        var item = game.getItemContainer(container).getItem(slot);
        return item == null ? -1 : item.getId();
    }

    String command() { return actions.command(); }
    String status() { return status; }
}
