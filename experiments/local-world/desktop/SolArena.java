import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import net.runelite.api.ChatMessageType;
import net.runelite.api.Perspective;
import net.runelite.api.RuneLiteObject;
import net.runelite.api.coords.LocalPoint;

/** Client-side objects for the inner arena. The worker owns tile collision and damage. */
final class SolArena {
    private final List<RuneLiteObject> scenery = new ArrayList<>(), crystals = new ArrayList<>();
    private final List<bx> effects = new ArrayList<>();
    private final java.util.Map<LocalPoint,Integer> pendingSand = new java.util.HashMap<>();
    private int arenaTick;
    private String lastMessage = "";

    private static String text(ByteBuffer input) {
        byte[] bytes = new byte[input.getChar()];
        input.get(bytes);
        return new String(bytes,StandardCharsets.UTF_8);
    }

    private static RuneLiteObject place(client game, int modelId, int animation, LocalPoint tile, int angle) {
        var model = game.loadModel(modelId);
        if (model == null) return null;
        var object = game.createRuneLiteObject();
        object.setModel(model);
        object.setLocation(tile,game.getTopLevelWorldView().getPlane());
        object.setOrientation(angle);
        if (animation >= 0) {
            object.setAnimation(game.loadAnimation(animation));
            object.setShouldLoop(true);
        }
        object.setActive(true);
        return object;
    }

    private void raiseWalls(client game) {
        var view = game.getTopLevelWorldView();
        for (int x=19; x<=34; x++) for (int y=18; y<=33; y++) {
            if (x!=19 && x!=34 && y!=18 && y!=33) continue;
            if ((x<=20 || x>=33) && (y<=19 || y>=32)) continue;
            var tile = LocalPoint.fromWorld(view,1798+x,3132-y);
            int angle = y==18 ? 0 : y==33 ? 1024 : x==19 ? 1536 : 512;
            var wall = place(game,50963+((x+y)&1),7508,tile,angle);
            if (wall!=null) scenery.add(wall);
        }
    }

    void clear() {
        for (var object : scenery) object.setActive(false);
        for (var object : crystals) object.setActive(false);
        for (var effect : effects) effect.setFinished(true);
        pendingSand.clear();
        arenaTick = 0;
        scenery.clear();
        crystals.clear();
        effects.clear();
        lastMessage = "";
    }

    void update(client game, ByteBuffer data, int index) {
        var view = game.getTopLevelWorldView();
        if (scenery.isEmpty()) raiseWalls(game);
        String call = text(data), message = text(data);
        var boss = view.npcs().byIndex(index);
        if (boss != null && !call.isEmpty()) {
            boss.setOverheadText(call);
            boss.setOverheadCycle(32);
        }
        if (!message.isEmpty() && !message.equals(lastMessage))
            game.addChatMessage(ChatMessageType.GAMEMESSAGE,"",message,"");
        lastMessage = message;

        int count = data.getChar();
        for (int i=0; i<count; i++) {
            var tile = LocalPoint.fromWorld(view,data.getChar(),data.getChar());
            if (i < crystals.size()) crystals.get(i).setLocation(tile,view.getPlane());
            else {
                var orb = place(game,51243,10799,tile,0);
                if (orb!=null) crystals.add(orb);
            }
        }
        // LOC_ADD_CHANGE 50746 (Molten Sand) follows spot 2698 by five
        // server ticks. Retry on a cold model cache, and clear on reset.
        arenaTick++;
        pendingSand.entrySet().removeIf(entry -> {
            if (entry.getValue() > arenaTick) return false;
            var sand = place(game,51240,-1,entry.getKey(),0);
            if (sand == null) return false;
            scenery.add(sand);
            return true;
        });
        effects.removeIf(bx::finished);
        while (data.hasRemaining()) {
            int id = data.getChar();
            var tile = LocalPoint.fromWorld(view,data.getChar(),data.getChar());
            int delay = data.getChar(), height = data.getChar();
            if (id == 2698) pendingSand.put(tile,arenaTick+5);
            int z = Perspective.getTileHeight(game,tile,view.getPlane()) - height;
            var effect = new bx((df)view,id,view.getPlane(),tile.getX(),tile.getY(),z,delay,game.getGameCycle());
            view.getGraphicsObjects().addLast(effect);
            effects.add(effect);
        }
    }
}
