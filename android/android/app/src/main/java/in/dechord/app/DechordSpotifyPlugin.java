package in.dechord.app;

import android.app.Activity;
import android.content.Intent;
import android.webkit.CookieManager;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Spotify on the phone, as the desktop app hosts it (desktop/src/browserShim.ts
 * and main.ts): the same extension lib code (extension/lib/spotify.ts) runs in
 * the page against a `browser` global this plugin backs — here with the
 * phone's own pieces:
 *
 * - the `sp_dc` session cookie: typed into Spotify's login page in
 *   SpotifySignInActivity's WebView, kept by this app's CookieManager, read
 *   here. It never enters the page as a value the page could mishandle
 *   beyond the one explicit header the token mint sets — exactly the
 *   explicit-Cookie-header shape the desktop session rule uses.
 * - HTTP: the WebView cannot set Origin/Referer/Cookie headers on a fetch,
 *   and Spotify's token and Pathfinder endpoints want its own web player's.
 *   The page's rules (stored by the JS host shim, as the desktop's
 *   declarativeNetRequest rules) arrive here as plain headers on
 *   {@link #request}. Only Spotify's own hosts can be asked for, so the
 *   page cannot send the session cookie anywhere else.
 */
@CapacitorPlugin(name = "DechordSpotify")
public class DechordSpotifyPlugin extends Plugin {

    private static final String WEB_PLAYER = "https://open.spotify.com";
    private static final String[] HOSTS = {
        "open.spotify.com", "api-partner.spotify.com", "clienttoken.spotify.com", "open.spotifycdn.com"
    };
    private static final int CONNECT_MS = 15_000;
    private static final int READ_MS = 30_000;
    /** The web-player bundle is read by the page directly; answers here stay far smaller. */
    private static final int MOST_BYTES = 8 * 1024 * 1024;
    private static final String EXPIRED = "=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/";

    private final ExecutorService network = Executors.newCachedThreadPool();
    private ActivityResultLauncher<Intent> signIn;
    private PluginCall signingIn;

    @Override
    public void load() {
        signIn = getBridge().registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(), this::onSignIn);
    }

    /** The `sp_dc` session value, or null when nobody is signed in here: {cookie}. */
    @PluginMethod
    public void sessionCookie(PluginCall call) {
        JSObject out = new JSObject();
        out.put("cookie", sessionCookie());
        call.resolve(out);
    }

    /** Forgets the Spotify session in this app's cookie jar. */
    @PluginMethod
    public void clearSession(PluginCall call) {
        CookieManager cookies = CookieManager.getInstance();
        for (String base : new String[] {"https://open.spotify.com", "https://accounts.spotify.com"}) {
            cookies.setCookie(base, "sp_dc" + EXPIRED);
            cookies.setCookie(base, "sp_key" + EXPIRED);
        }
        cookies.flush();
        JSObject out = new JSObject();
        out.put("cleared", true);
        call.resolve(out);
        notifyListeners("sessionChanged", out);
    }

    /** Opens Spotify's login page; resolves {signedIn} when it closes. */
    @PluginMethod
    public void openSignIn(PluginCall call) {
        if (signingIn != null) {
            call.reject("Spotify's sign-in is already open");
            return;
        }
        signingIn = call;
        signIn.launch(new Intent(getContext(), SpotifySignInActivity.class));
    }

    private void onSignIn(ActivityResult result) {
        PluginCall call = signingIn;
        signingIn = null;
        if (call == null) return;
        boolean signedIn = result.getResultCode() == Activity.RESULT_OK && sessionCookie() != null;
        JSObject out = new JSObject();
        out.put("signedIn", signedIn);
        call.resolve(out);
        notifyListeners("sessionChanged", out);
    }

    /**
     * One HTTP exchange with Spotify, headers as the page's rules set them:
     * {method, url, headers, body} → {status, body}. Runs on a worker thread.
     */
    @PluginMethod
    public void request(PluginCall call) {
        String url = call.getString("url", "");
        String method = call.getString("method", "GET").toUpperCase();
        JSObject headers = call.getObject("headers");
        String body = call.hasOption("body") && !call.getData().isNull("body") ? call.getString("body") : null;
        if (!allowed(url)) {
            call.reject("Not a Spotify address");
            return;
        }
        network.execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(CONNECT_MS);
                connection.setReadTimeout(READ_MS);
                connection.setRequestMethod(method);
                if (headers != null) {
                    Iterator<String> names = headers.keys();
                    while (names.hasNext()) {
                        String name = names.next();
                        connection.setRequestProperty(name, headers.optString(name, ""));
                    }
                }
                if (body != null && !"GET".equals(method) && !"HEAD".equals(method)) {
                    connection.setDoOutput(true);
                    try (OutputStream out = connection.getOutputStream()) {
                        out.write(body.getBytes(StandardCharsets.UTF_8));
                    }
                }
                int status = connection.getResponseCode();
                InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                JSObject answer = new JSObject();
                answer.put("status", status);
                answer.put("body", stream == null ? "" : read(stream));
                call.resolve(answer);
            } catch (IOException error) {
                call.reject("Couldn't reach Spotify: " + error.getMessage());
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    private String sessionCookie() {
        String all = CookieManager.getInstance().getCookie(WEB_PLAYER);
        if (all == null) return null;
        for (String part : all.split(";")) {
            String trimmed = part.trim();
            if (trimmed.startsWith("sp_dc=")) {
                String value = trimmed.substring("sp_dc=".length());
                return value.isEmpty() ? null : value;
            }
        }
        return null;
    }

    private static boolean allowed(String url) {
        try {
            URI uri = new URI(url);
            if (!"https".equals(uri.getScheme()) || uri.getUserInfo() != null || uri.getHost() == null) return false;
            for (String host : HOSTS) {
                if (host.equals(uri.getHost())) return true;
            }
            return false;
        } catch (Exception malformed) {
            return false;
        }
    }

    private static String read(InputStream stream) throws IOException {
        try (InputStream in = stream; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16 * 1024];
            int count;
            while ((count = in.read(buffer)) != -1) {
                out.write(buffer, 0, count);
                if (out.size() > MOST_BYTES) throw new IOException("answer too long");
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
