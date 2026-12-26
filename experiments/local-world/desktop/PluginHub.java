import java.io.IOException;
import java.util.regex.Pattern;
import net.runelite.client.RuneLiteProperties;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** Keep the shared RuneLite HTTP client offline except for Plugin Hub downloads. */
public final class PluginHub {
    private static final String MANIFEST = "/plugins/manifest/" + RuneLiteProperties.getPluginHubVersion();
    private static final String FILE = "[a-zA-Z0-9-]+_[a-zA-Z0-9_-]{43}";
    private static final Pattern ASSET = Pattern.compile(
        "/plugins/(jar/" + FILE + "\\.jar|icon/" + FILE + "\\.png)");

    private static native byte[] download(String path);

    public static OkHttpClient httpClient() {
        return new OkHttpClient.Builder().followRedirects(false).addInterceptor(chain -> {
            var request = chain.request();
            var url = request.url();
            String path = url.encodedPath();
            if (!request.method().equals("GET") || !url.isHttps() || url.port() != 443
                    || !url.host().equals("repo.runelite.net") || url.query() != null
                    || !(path.equals(MANIFEST + "_full.js") || path.equals(MANIFEST + "_lite.js")
                         || ASSET.matcher(path).matches())) {
                throw new IOException("Offline session");
            }
            if (!Boolean.getBoolean("fortis.browser")) return chain.proceed(request);

            // CheerpJ has no TCP transport. Return the original bytes so RuneLite
            // performs its normal manifest signature and plugin hash checks.
            byte[] data = WasmFiles.ENABLED ? WasmFiles.download(path) : download(path);
            if (data == null) throw new IOException("Plugin Hub download failed: " + path);
            return new Response.Builder().request(request).protocol(Protocol.HTTP_1_1)
                .code(200).message("OK").body(ResponseBody.create(null, data)).build();
        }).build();
    }
}
