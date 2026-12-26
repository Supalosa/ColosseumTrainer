import java.io.IOException;
import net.runelite.client.RuneLiteProperties;
import okhttp3.Request;
import okhttp3.RequestBody;

/** Exercise the actual HTTP interceptor without making network requests. */
public final class PluginHubCheck {
    public static void main(String[] args) throws Exception {
        var allowed = new IOException("Reached transport");
        var http = PluginHub.httpClient().newBuilder().addInterceptor(chain -> {
            throw allowed;
        }).build();
        if (http.followRedirects()) throw new AssertionError("Redirects enabled");
        String base = "https://repo.runelite.net/plugins/";
        String manifest = base + "manifest/" + RuneLiteProperties.getPluginHubVersion();
        String file = "0-xp-drops_UyHpEiLvRrjz7KpQ_InTBY65xnp62B_4HVaN8V0GkTQ";
        var full = new Request.Builder().url(manifest + "_full.js").build();
        for (var request : new Request[]{
                full, new Request.Builder().url(manifest + "_lite.js").build(),
                new Request.Builder().url(base + "jar/" + file + ".jar").build(),
                new Request.Builder().url(base + "icon/" + file + ".png").build()}) {
            try {
                http.newCall(request).execute();
                throw new AssertionError(request);
            } catch (IOException e) {
                if (e != allowed) throw e;
            }
        }
        for (var request : new Request[]{
                full.newBuilder().post(RequestBody.create(null, "")).build(),
                full.newBuilder().url(full.url().newBuilder().host("example.com").build()).build(),
                full.newBuilder().url(full.url().newBuilder().scheme("http").build()).build(),
                full.newBuilder().url(full.url().newBuilder().port(8443).build()).build(),
                full.newBuilder().url(full.url() + "?extra=1").build(),
                full.newBuilder().url(base + "jar/unsigned.jar").build(),
                full.newBuilder().url(base + "manifest/other_full.js").build()}) {
            try {
                http.newCall(request).execute();
                throw new AssertionError(request);
            } catch (IOException e) {
                if (!"Offline session".equals(e.getMessage())) throw e;
            }
        }
    }
}
