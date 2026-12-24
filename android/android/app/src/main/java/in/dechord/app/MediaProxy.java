package in.dechord.app;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import fi.iki.elonen.NanoHTTPD;

/**
 * Dechord's media and InnerTube proxy, on the device.
 *
 * Why a phone needs one at all: googlevideo and youtubei only serve a request
 * that carries YouTube's own Origin/Referer, and a WebView can't set those on
 * an XHR (they are forbidden headers). On the desktop the Electron session and
 * the browser extension add them; on Android this proxy does, and the page
 * talks to 127.0.0.1 instead of talking to YouTube.
 *
 * It is a straight pass-through: same method, same body, same status, same
 * bytes, with Range support so audio seeking and MSE segment fetches work, and
 * no request or response body is stored. The only thing added is the headers
 * YouTube wants, and CORS headers on the way back so the WebView will read the
 * answer. That goes for refusals too: the player's recovery depends on seeing them.
 */
public class MediaProxy extends NanoHTTPD {

    /** Only these hosts are proxied; anything else is refused, not forwarded. */
    private static final String[] ALLOWED_SUFFIXES = {
            ".googlevideo.com",
            ".youtube.com",
            ".ytimg.com",
            ".ggpht.com",
            ".googleusercontent.com",
    };

    private static final String YOUTUBE_ORIGIN = "https://www.youtube.com";

    /** The one proxy this process runs. */
    private static MediaProxy running;

    public MediaProxy() {
        super("127.0.0.1", 0);
    }

    /**
     * Starts the proxy (idempotent) and remembers it for the plugin.
     * Named to not collide with NanoHTTPD's instance start(): a static method
     * cannot override an inherited instance method, and javac rejects it.
     */
    public static synchronized void startProxy() throws IOException {
        if (running != null) return;
        MediaProxy proxy = new MediaProxy();
        proxy.start(NanoHTTPD.SOCKET_READ_TIMEOUT, true);
        running = proxy;
    }

    /** Stops the proxy if this process started one. See startProxy() on names. */
    public static synchronized void stopProxy() {
        if (running == null) return;
        running.stop();
        running = null;
    }

    /** The port the proxy bound, or 0 when it isn't running. */
    public static synchronized int currentPort() {
        return running == null ? 0 : running.getListeningPort();
    }

    public static boolean isAllowed(String host) {
        if (host == null) return false;
        for (String suffix : ALLOWED_SUFFIXES) {
            if (host.endsWith(suffix) || host.equals(suffix.substring(1))) return true;
        }
        return false;
    }

    /**
     * Whether a request goes out as YouTube's own web page. Audio URLs handed to
     * the VISIONOS client don't: that client sends no Origin or Referer, and with
     * a web page's they are refused part-way through a track. The desktop's and
     * the extension's rule 7 (extension/lib/rules.ts) does the same.
     */
    static boolean wantsYouTubeOrigin(String host, String query) {
        boolean media = host != null && (host.equals("googlevideo.com") || host.endsWith(".googlevideo.com"));
        return !media || query == null || !("&" + query + "&").contains("&c=VISIONOS&");
    }

    /** Any status as NanoHTTPD wants it, also those its own list doesn't have (it drops the connection for null). */
    static Response.IStatus statusOf(final int code) {
        Response.Status known = Response.Status.lookup(code);
        if (known != null) return known;
        return new Response.IStatus() {
            @Override public String getDescription() { return code + " Upstream"; }
            @Override public int getRequestStatus() { return code; }
        };
    }

    @Override
    public Response serve(IHTTPSession session) {
        // The target URL travels base64'd in the path: /p/<base64url>?<query>
        String uri = session.getUri();
        if (!uri.startsWith("/p/")) {
            return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "Dechord proxy");
        }
        String encoded = uri.substring(3);
        String target;
        try {
            target = new String(android.util.Base64.decode(encoded, android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP), "UTF-8");
        } catch (Exception error) {
            return newFixedLengthResponse(Response.Status.BAD_REQUEST, "text/plain", "bad target");
        }
        if (!target.startsWith("https://")) {
            return newFixedLengthResponse(Response.Status.BAD_REQUEST, "text/plain", "https only");
        }
        String query = session.getQueryParameterString();
        if (query != null && !query.isEmpty()) target += "?" + query;

        HttpURLConnection connection = null;
        try {
            URL url = new URL(target);
            if (!isAllowed(url.getHost())) {
                return newFixedLengthResponse(Response.Status.FORBIDDEN, "text/plain", "host not proxied");
            }
            connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(true);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setRequestMethod(session.getMethod().toString());

            Map<String, String> headers = session.getHeaders();
            String range = headers.get("range");
            if (range != null) connection.setRequestProperty("Range", range);

            if (wantsYouTubeOrigin(url.getHost(), url.getQuery())) {
                // The headers YouTube insists on, and that a page cannot set.
                connection.setRequestProperty("Origin", YOUTUBE_ORIGIN);
                connection.setRequestProperty("Referer", YOUTUBE_ORIGIN + "/");
                connection.setRequestProperty("X-Origin", YOUTUBE_ORIGIN);
            }
            connection.setRequestProperty("User-Agent",
                    "Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36");

            Map<String, String> body = new HashMap<>();
            if ("POST".equals(session.getMethod().toString())) {
                session.parseBody(body);
                String payload = body.get("postData");
                if (payload != null) {
                    connection.setDoOutput(true);
                    // InnerTube rejects preflights, so the body is plain text.
                    connection.setRequestProperty("Content-Type", "text/plain;charset=UTF-8");
                    try (OutputStream out = connection.getOutputStream()) {
                        out.write(payload.getBytes("UTF-8"));
                    }
                }
            }

            int status = connection.getResponseCode();
            InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            String contentType = connection.getContentType();
            // googlevideo refuses with an empty body, for which HttpURLConnection
            // has no stream. The page has to see the refusal itself: the player
            // answers a 403 with new URLs and anything vaguer by asking again.
            Response response = input == null
                    ? newFixedLengthResponse(statusOf(status), "text/plain", "")
                    : newChunkedResponse(
                            statusOf(status),
                            contentType == null ? "application/octet-stream" : contentType,
                            new BufferedInputStream(input, 64 * 1024));

            // Let the page read the answer: the proxy is same-origin to the app.
            response.addHeader("Access-Control-Allow-Origin", "*");
            response.addHeader("Access-Control-Allow-Headers", "*");
            response.addHeader("Access-Control-Expose-Headers", "*");
            String contentRange = connection.getHeaderField("Content-Range");
            if (contentRange != null) response.addHeader("Content-Range", contentRange);
            String acceptRanges = connection.getHeaderField("Accept-Ranges");
            response.addHeader("Accept-Ranges", acceptRanges == null ? "bytes" : acceptRanges);
            String length = connection.getHeaderField("Content-Length");
            if (length != null && contentRange == null && input != null) response.addHeader("Content-Length", length);
            String retryAfter = connection.getHeaderField("Retry-After");
            if (retryAfter != null) response.addHeader("Retry-After", retryAfter);
            return response;
        } catch (Exception error) {
            // YouTube couldn't be reached. Deliberately without the CORS header:
            // the page then sees a failed request, as with no proxy in between,
            // rather than an answer from YouTube that was never given.
            return newFixedLengthResponse(Response.Status.INTERNAL_ERROR, "text/plain", String.valueOf(error));
        }
    }

    /** Reads a whole stream (kept small: only used for error text). */
    static String readAll(InputStream input) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[4096];
        int read;
        while ((read = input.read(chunk)) > 0) buffer.write(chunk, 0, read);
        return buffer.toString("UTF-8");
    }

    static String header(List<String> values) {
        return values == null || values.isEmpty() ? null : values.get(0);
    }
}
