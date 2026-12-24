package in.dechord.app;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Reads from Google's APIs as the signed-in account. Only the requests Dechord
 * makes are possible: GET, from the two addresses below, so nothing the page
 * asks for can send the account's token elsewhere or change the account.
 */
final class GoogleApi {

    static final String USER_INFO = "https://www.googleapis.com/oauth2/v3/userinfo";
    private static final String YOUTUBE = "/youtube/v3/";
    private static final int CONNECT_MS = 15_000;
    private static final int READ_MS = 20_000;
    /** A page of fifty rows is some 100 KB; anything past this is not an answer to one of our questions. */
    private static final int MOST_BYTES = 4 * 1024 * 1024;

    static final class Answer {
        final int status;
        final String body;

        Answer(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    private GoogleApi() {}

    static boolean isAllowed(String url) {
        try {
            URI uri = new URI(url);
            return "https".equals(uri.getScheme())
                && "www.googleapis.com".equals(uri.getRawAuthority())
                && uri.getRawPath().startsWith(YOUTUBE)
                && uri.normalize().getRawPath().startsWith(YOUTUBE)
                && !uri.getRawPath().contains("%");
        } catch (Exception malformed) {
            return false;
        }
    }

    /** Asks [url] as the holder of [token]. Runs on a worker thread. */
    static Answer get(String url, String token) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        try {
            connection.setConnectTimeout(CONNECT_MS);
            connection.setReadTimeout(READ_MS);
            // A redirect would carry the token along to wherever it points.
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("Accept", "application/json");
            int status = connection.getResponseCode();
            InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            return new Answer(status, stream == null ? "" : read(stream));
        } finally {
            connection.disconnect();
        }
    }

    /** "0A:1B:…", the way keytool and Google Cloud write it. */
    static String fingerprint(byte[] digest) {
        StringBuilder text = new StringBuilder();
        for (byte value : digest) {
            if (text.length() > 0) text.append(':');
            text.append(String.format("%02X", value & 0xff));
        }
        return text.toString();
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
