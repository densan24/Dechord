package in.dechord.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class GoogleAccountTest {

    @Test
    public void theTokenOnlyGoesToTheYouTubeDataApi() {
        assertTrue(GoogleApi.isAllowed("https://www.googleapis.com/youtube/v3/playlists?part=snippet&mine=true&pageToken=CAUQAA%3D%3D"));
        for (String url : new String[] {
            "http://www.googleapis.com/youtube/v3/playlists",
            "https://www.googleapis.com.evil.example/youtube/v3/playlists",
            "https://www.googleapis.com@evil.example/youtube/v3/playlists",
            "https://www.googleapis.com:8443/youtube/v3/playlists",
            "https://evil.example/youtube/v3/playlists",
            "https://www.googleapis.com/drive/v3/files",
            "https://www.googleapis.com/youtube/v3/../../drive/v3/files",
            "https://www.googleapis.com/youtube/v3/%2e%2e/%2e%2e/drive/v3/files",
            "https://www.googleapis.com/oauth2/v3/userinfo",
            "",
            null,
        }) {
            assertFalse(String.valueOf(url), GoogleApi.isAllowed(url));
        }
    }

    @Test
    public void aBuildGoogleDoesNotKnowIsNamedAsThat() {
        assertEquals(GoogleProblem.NOT_REGISTERED, GoogleProblem.of(10, "10: "));
        assertEquals(GoogleProblem.NOT_REGISTERED,
            GoogleProblem.of(8, "8: [8] Unknown error [status=UNREGISTERED_ON_API_CONSOLE]."));
    }

    @Test
    public void losingTheNetworkIsNotBeingSignedOut() {
        assertEquals(GoogleProblem.OFFLINE, GoogleProblem.of(7, null));
        assertEquals(GoogleProblem.SIGN_IN_NEEDED, GoogleProblem.of(4, null));
        assertEquals(GoogleProblem.CANCELED, GoogleProblem.of(16, null));
        assertEquals(GoogleProblem.NO_PLAY_SERVICES, GoogleProblem.of(17, null));
        assertEquals(GoogleProblem.FAILED, GoogleProblem.of(8, "8: Internal error"));
        assertEquals(GoogleProblem.FAILED, GoogleProblem.of(-1, null));
    }

    @Test
    public void theFingerprintReadsAsGoogleCloudWritesIt() {
        assertEquals("0A:FF:00:7B", GoogleAccountPlugin.fingerprint(new byte[] {0x0a, (byte) 0xff, 0, 0x7b}));
    }
}
