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
    private final SolArena sol = new SolArena();
    private final WaveTiming timing = new WaveTiming(body -> deliver(jo.em,body));
    private WaveControls controls;
    private int currentWave;
    private final GearPreload gear = new GearPreload();
    void openControls() {
        controls = new WaveControls(game,actions,currentWave,layout,controls);
        controls.cover(settingsOpen);
    }
    private static final int[] COMBAT_SKILLS = {0,1,2,4,6};
    private static final int XP_BYTES = COMBAT_SKILLS.length * Integer.BYTES;
    private final int[] experience = new int[COMBAT_SKILLS.length];
    private final int[] levels = {99,99,99,99,99};
    private WorldTransport socket;
    private byte[] lastTick;
    private int tick;
    private long previousTickNanos;
    // Allow faster recovery only when multiple complete snapshots are waiting.
    private static final long MIN_TICK_SPACING_NS = 480_000_000L;
    private static final long RECOVERY_SPACING_NS = 300_000_000L;
    private GameInterfaces.Layout layout;
    GameInterfaces.Layout layout() { return layout; }
    private volatile boolean settingsOpen;
    boolean groupXp;
    private boolean xpDrops = true;
    boolean xpDrops() { return xpDrops; }
    private static final int EFFECT_BYTES = 14;
    private int weapon = -1;
    private volatile String status = "waiting";

    WorldSession(client game) {
        this.game = game;
        Arrays.fill(experience,13_034_431); // Initial level-99 skill packets.
        actions = new ClientActions(game);
        layout = actions.layout();
    }

    void initialLayout(int root) {
        for (var choice : GameInterfaces.Layout.values()) {
            if (choice.root == root) {
                layout = choice;
                actions.initialLayout(choice);
                return;
            }
        }
        throw new IllegalArgumentException("Unknown initial layout " + root);
    }

    void receive(String base64Frame) {
        receive(Base64.getDecoder().decode(base64Frame));
    }

    void receive(byte[] frame) {
        if (!inbox.offer(frame))
            throw new IllegalStateException("Local server backlog");
    }

    byte[] login() {
        byte[] frame = inbox.remove();
        if (frame.length != 4608) throw new IllegalArgumentException("Invalid player spawn");
        socket = new WorldTransport(game);
        actions.install();
        byte[] initial = inbox.peek();
        if (initial != null) {
            // Login has no NPCs, projectiles or sounds.
            gear.request(game,initial,20);
            gear.request(game,initial,initial.length-11-XP_BYTES-EFFECT_BYTES-56);
            gear.poll(game);
        }
        status = "spawned";
        return frame;
    }

    private volatile boolean showKeybinds;
    void requestKeybinds() { showKeybinds = true; }

    void remap(java.awt.event.KeyEvent event) { actions.keybinds.remap(event,settingsOpen); }

    void initializeKeybinds() { actions.keybinds.open(game,this); }

    void deliver(jo type, byte[] body) {
        // The simulation envelope retains its original stat, varp and slot
        // layout. Translate only the dirty records sent to revision 243.
        if (type == jo.ak) {
            body = new byte[]{(byte)(128+body[5]),body[3],body[2],body[1],body[0],
                (byte)-body[4],body[6]};
        } else if (type == jo.dp) {
            body = new byte[]{body[2],body[3],body[4],body[5],body[1],body[0]};
        } else if (type == jo.ar) {
            for (int i=8; i<body.length; i+=3) {
                byte low=body[i], high=body[i+1];
                body[i]=(byte)(body[i+2]-128);
                body[i+1]=(byte)(low^128);
                body[i+2]=high;
            }
        }
        socket.deliver(type,body);
    }

    void poll() {
        gear.poll(game);
        npcs.maintainCharges(game);
        // Handle the request after the widget script and packet writer return.
        actions.keybinds.flush(game,this);
        if (layout != actions.layout()) {
            actions.layout().apply(game,this,layout,settingsOpen);
            layout = actions.layout();
            if (controls != null) openControls();
        }
        if (showKeybinds) {
            actions.openSettings();
            // IF_RESYNC is processed by the game on a subsequent cycle.
            if (settingsOpen && actions.keybinds.show(game)) showKeybinds = false;
        }
        if (xpDrops != actions.xpDrops() || settingsOpen != actions.settingsOpen()) {
            xpDrops = actions.xpDrops();
            GameInterfaces.bits(game,this,4702,xpDrops ? 1 : 0);
            settingsOpen = actions.settingsOpen();
            GameInterfaces.sync(game,this,layout,settingsOpen);
            if (controls != null) controls.cover(settingsOpen);
        }
        if (WasmFiles.ENABLED) WasmDesktop.flushCommands(this);
        int pending = inbox.size() + (WasmFiles.ENABLED ? WasmDesktop.pendingFrames() : 0);
        if (pending == 0) return;
        long spacing = pending > 1 ? RECOVERY_SPACING_NS : MIN_TICK_SPACING_NS;
        if (previousTickNanos != 0 && System.nanoTime() - previousTickNanos < spacing) return;
        if (WasmFiles.ENABLED && inbox.isEmpty()) WasmDesktop.receiveTick(this);
        // RuneLite processes one GameTick per client cycle. Never merge a
        // backlog of distinct server updates into a single client event.
        byte[] frame = inbox.poll();
        if (frame != null) {
            // NPC records, optional length-suffixed Sol data, then wave, phase and count.
            int footer = frame.length - 3;
            int wave = currentWave = frame[footer] & 255;
            String phase = PHASES[frame[footer+1] & 255];
            int count = frame[footer+2] & 255;
            int solBytes = wave == 12 ? ByteBuffer.wrap(frame).getChar(footer-2)+2 : 0;
            int offset = footer - solBytes - NpcPackets.RECORD_SIZE * count;
            byte[] snapshot = frame;
            int projectiles = frame[offset-1] & 255;
            int graphics = offset-1-ProjectilePackets.RECORD_SIZE*projectiles;
            int timer = (frame[graphics-2]&255)*256 + (frame[graphics-1]&255);
            int xpStart = graphics-7-XP_BYTES;
            int trailer = xpStart-EFFECT_BYTES;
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
            deliver(jo.bc, Arrays.copyOfRange(frame,112,end));
            npcs.update(this,game,snapshot,offset,count);
            timing.update(tick,wave,phase);
            int spot = effects.getChar(trailer+12);
            if (spot != 65535) game.getLocalPlayer().createSpotAnim(0,spot,0,0);
            for (int i=soundStart; i<trailer; i+=4)
                game.playSoundEffect(effects.getChar(i),0,0,0,effects.getChar(i+2));
            int combat = effects.getChar(trailer+2), range = effects.getChar(trailer+4);
            int surge = effects.getChar(trailer+6), flags = effects.getChar(trailer+10);
            GameInterfaces.bits(game,this,8429,combat,8430,combat,8431,combat,13663,combat,
                8432,range,16270,surge,4103,(flags >> 1) & 1,16577,(flags >> 2) & 1);
            GameInterfaces.changedVarp(game,this,300,effects.getChar(trailer+8)*10);
            GameInterfaces.changedVarp(game,this,301,flags & 1);
            ProjectilePackets.send(this,game,npcs,snapshot,graphics,projectiles);
            if (controls != null) controls.update(wave,phase,timer);
            if (wave == 12 && count > 0 && effects.getChar(offset+2) == 12821 && "active".equals(phase)) {
                sol.update(game,ByteBuffer.wrap(snapshot,footer-solBytes,solBytes-2).slice(),effects.getChar(offset));
                if (controls != null) controls.bossHealth(effects.getChar(offset+10));
            } else sol.clear();
            if (tick == 0) {
                for (int init = end; init < tail; init += 7)
                    deliver(jo.ak, Arrays.copyOfRange(frame,init,init+7));
            }
            // The trainer applies starting boosts and resolves potion effects.
            for (int i=0; i<COMBAT_SKILLS.length; i++) {
                int level = snapshot[graphics-7+i] & 255;
                int xp = effects.getInt(xpStart+i*4);
                if (level == levels[i] && xp == experience[i]) continue;
                levels[i] = level;
                experience[i] = xp;
                deliver(jo.ak,ByteBuffer.allocate(7).order(java.nio.ByteOrder.LITTLE_ENDIAN)
                    .putInt(xp).put((byte)(128+99)).put((byte)-COMBAT_SKILLS[i]).put((byte)-level).array());
            }
            // Only dirty containers/stats generate client-side listener events.
            changed(frame,jo.an,-58,2);  // energy
            changed(frame,jo.ar,-56,50); // equipment
            changed(frame,jo.dp,-6,6);   // run mode
            changed(frame,jo.ak,0,7);    // hitpoints
            changed(frame,jo.ak,7,7);    // prayer
            changed(frame,jo.dp,14,6);   // active prayers
            changed(frame,jo.ar,20,92);  // inventory
            int equipped = item(94,3);
            if (equipped != weapon) {
                weapon = equipped;
                GameInterfaces.weaponChanged(game,this,weapon);
            }
            deliver(jo.ay, new byte[0]); // Native end-of-tick event for RuneLite.
            long now = System.nanoTime();
            long tickMillis = previousTickNanos == 0 ? 0 : Math.round((now - previousTickNanos) / 1e6);
            previousTickNanos = now;
            var gpu = game.getDrawCallbacks();
            if (gpu instanceof LockedGpu) {
                ((LockedGpu)gpu).allowWarmup="waiting".equals(phase) || "countdown".equals(phase);
                ((LockedGpu)gpu).setCombatActive(game, "active".equals(phase));
            }
            if (FrameTiming.INSTANCE != null) {
                boolean measure = "active".equals(phase) ? count > 0
                    : controls != null && !"countdown".equals(phase);
                FrameTiming.INSTANCE.phase(wave, measure ? phase : null);
            }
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
                +" zeal="+game.getServerVarbitValue(16577)+" zealUnlocked="+game.getServerVarbitValue(16578)
                +" surge="+game.getServerVarbitValue(16270)
                +" sfx="+game.getPreferences().getSoundEffectVolume()
                +" resized="+game.isResized()+" stones="+game.getServerVarbitValue(4607)
                +" groupXp="+game.getServerVarbitValue(4696)+" xpDrops="+game.getServerVarbitValue(4702)+" magicXp="+game.getSkillExperience(Skill.MAGIC)
                +" tickMs="+tickMillis+" viewport="+game.getViewportWidth()+"x"+game.getViewportHeight();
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
    private void changed(byte[] frame, jo type, int offset, int length) {
        int start = offset < 0 ? frame.length + offset : offset;
        if (lastTick != null) {
            int prev = offset < 0 ? lastTick.length + offset : offset;
            if (Arrays.equals(frame,start,start+length,lastTick,prev,prev+length)) return;
        }
        deliver(type,Arrays.copyOfRange(frame,start,start+length));
        if (type == jo.ar) gear.observe(game,offset == 20 ? 93 : 94);
    }

    private int item(int container, int slot) {
        var item = game.getItemContainer(container).getItem(slot);
        return item == null ? -1 : item.getId();
    }

    String command() { return actions.command(); }
    String status() { return status; }
}
