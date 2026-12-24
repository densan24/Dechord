package in.dechord.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class MediaProxyTest {

    @Test
    public void visionOsAudioGoesOutWithoutAWebPagesOrigin() {
        assertFalse(MediaProxy.wantsYouTubeOrigin("rr3---sn-abc.googlevideo.com", "expire=1&c=VISIONOS&n=x"));
        assertFalse(MediaProxy.wantsYouTubeOrigin("rr3---sn-abc.googlevideo.com", "c=VISIONOS"));
    }

    @Test
    public void everythingElseGoesOutAsYouTube() {
        assertTrue(MediaProxy.wantsYouTubeOrigin("rr3---sn-abc.googlevideo.com", "expire=1&c=WEB"));
        assertTrue(MediaProxy.wantsYouTubeOrigin("rr3---sn-abc.googlevideo.com", "abc=VISIONOS&c=MWEB"));
        assertTrue(MediaProxy.wantsYouTubeOrigin("rr3---sn-abc.googlevideo.com", null));
        assertTrue(MediaProxy.wantsYouTubeOrigin("www.youtube.com", "c=VISIONOS"));
        assertTrue(MediaProxy.wantsYouTubeOrigin("notgooglevideo.com", "c=VISIONOS"));
    }

    @Test
    public void everyStatusReachesThePageAsItWas() {
        for (int code : new int[] {200, 206, 403, 404, 410, 416, 429, 500, 502, 503, 504}) {
            assertEquals(code, MediaProxy.statusOf(code).getRequestStatus());
            assertTrue(MediaProxy.statusOf(code).getDescription().startsWith(code + " "));
        }
    }

    @Test
    public void onlyYouTubesHostsAreProxied() {
        assertTrue(MediaProxy.isAllowed("rr3---sn-abc.googlevideo.com"));
        assertTrue(MediaProxy.isAllowed("www.youtube.com"));
        assertFalse(MediaProxy.isAllowed("evilyoutube.com"));
        assertFalse(MediaProxy.isAllowed("youtube.com.evil.example"));
        assertFalse(MediaProxy.isAllowed(null));
    }
}
