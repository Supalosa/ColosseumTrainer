import com.google.gson.Gson;
import com.google.gson.JsonObject;
import java.io.InputStreamReader;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.nio.ByteBuffer;
import java.nio.IntBuffer;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import net.runelite.api.GameObject;
import net.runelite.api.Model;
import net.runelite.api.Renderable;
import net.runelite.client.callback.RenderCallbackManager;

// Test only. Run the signed 1.13.10 ModelUploader and injected rev 243
// projection on the same synthetic models as webgl/check-models.mjs.
class ModelOracle {
    int vertexCount, faceCount, diameter, radius;
    byte transparency, hue, saturation, luminance, amount;
    float[] vx, vy, vz;
    int[] i1, i2, i3, c1, c2, c3, t1, t2, t3;
    byte[] textureFaces, priorities, transparencies, bias;
    short[] textures;

    static class Pose {
        int x, y, z, orientation;
        float cameraX, cameraY, cameraZ, pitch, yaw;
        boolean sorted, prioritySort;
    }

    Model model(Pose p) {
        return (Model) Proxy.newProxyInstance(Model.class.getClassLoader(), new Class<?>[]{Model.class},
            (obj, method, args) -> {
                switch (method.getName()) {
                    case "calculateBoundsCylinder": return null;
                    case "getRenderMode": return p.prioritySort ? Renderable.RENDERMODE_SORTED_NO_DEPTH : Renderable.RENDERMODE_DEFAULT;
                    case "getModelHeight": return 95;
                    case "getVerticesCount": return vertexCount;
                    case "getFaceCount": return faceCount;
                    case "getVerticesX": return vx;
                    case "getVerticesY": return vy;
                    case "getVerticesZ": return vz;
                    case "getFaceIndices1": return i1;
                    case "getFaceIndices2": return i2;
                    case "getFaceIndices3": return i3;
                    case "getFaceColors1": return c1;
                    case "getFaceColors2": return c2;
                    case "getFaceColors3": return c3;
                    case "getDiameter": return diameter;
                    case "getRadius": return radius;
                    case "getFaceTextures": return textures;
                    case "getFaceTransparencies": return transparencies;
                    case "getFaceRenderPriorities": return priorities;
                    case "getFaceBias": return bias;
                    case "getTextureFaces": return textureFaces;
                    case "getTexIndices1": return t1;
                    case "getTexIndices2": return t2;
                    case "getTexIndices3": return t3;
                    case "getTransparency": return transparency;
                    case "getOverrideHue": return hue;
                    case "getOverrideSaturation": return saturation;
                    case "getOverrideLuminance": return luminance;
                    case "getOverrideAmount": return amount;
                    default: throw new AssertionError(method);
                }
            });
    }

    static GameObject actor(Model model, Pose p) {
        return (GameObject) Proxy.newProxyInstance(GameObject.class.getClassLoader(), new Class<?>[]{GameObject.class},
            (obj, method, args) -> {
                switch (method.getName()) {
                    case "getRenderable": return model;
                    case "getX": return p.x;
                    case "getY": return p.z;
                    case "getPlane": return 2;
                    default: throw new AssertionError(method);
                }
            });
    }

    static Object instance(String name) throws Exception {
        var ctor=Class.forName("net.runelite.client.plugins.gpu."+name).getDeclaredConstructor();
        ctor.setAccessible(true);
        return ctor.newInstance();
    }

    public static void main(String[] args) throws Exception {
        var uploader=instance("ModelUploader");
        var thread=instance("GpuPlugin$RenderThread");
        var methods=new HashMap<String, Method>();
        for (var method:uploader.getClass().getDeclaredMethods()) {
            method.setAccessible(true);
            methods.put(method.getName(),method);
        }
        var projection=new ey(0,0,0,new vg(0),new vg(0),0,0);
        var gson=new Gson();
        var opaque=IntBuffer.allocate(8192*18);
        var alpha=IntBuffer.allocate(8192*18);
        var bridge=new WebGLModels(new RenderCallbackManager());
        var data=WebGLModels.class.getDeclaredField("data");
        data.setAccessible(true);
        for (var entry:gson.fromJson(new InputStreamReader(System.in),JsonObject[].class)) {
            var p=gson.fromJson(entry.get("pose"), Pose.class);
            var m=gson.fromJson(entry.get("model"), ModelOracle.class).model(p);
            opaque.clear();
            alpha.clear();
            if (p.sorted) {
                // The top-level scene sets these fields immediately before draw.
                projection.pg=p.cameraX;
                projection.xs=p.cameraY;
                projection.yx=p.cameraZ;
                projection.ph=(float)Math.sin(p.pitch);
                projection.uf=(float)Math.cos(p.pitch);
                projection.fl=(float)Math.sin(p.yaw);
                projection.ld=(float)Math.cos(p.yaw);
                methods.get("uploadSortedModel").invoke(uploader,thread,projection,m,p.orientation,
                    p.x,p.y,p.z,(int)p.cameraX,(int)p.cameraY,(int)p.cameraZ,opaque,alpha,p.prioritySort);
            } else {
                methods.get("uploadTempModel").invoke(uploader,m,p.orientation,p.x,p.y,p.z,
                    (int)p.cameraX,(int)p.cameraY,(int)p.cameraZ,opaque);
            }
            // Emit the production packet for the same input independently.
            bridge.begin(null,1,0);
            boolean temporary=p.prioritySort || m.getTransparency()!=0;
            if (!bridge.add(null,actor(m,p),m,p.orientation,p.x,p.y,p.z,temporary))
                throw new AssertionError("Model rejected");
            var buffer=(ByteBuffer)data.get(bridge);
            byte[] packet=new byte[buffer.position()];
            buffer.flip().get(packet);
            System.out.println(gson.toJson(new Object[]{Arrays.copyOf(opaque.array(),opaque.position()),
                Arrays.copyOf(alpha.array(),alpha.position()),Base64.getEncoder().encodeToString(packet)}));
        }
    }
}
