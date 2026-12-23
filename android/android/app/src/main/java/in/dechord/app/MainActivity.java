package in.dechord.app;

import android.os.Bundle;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import android.util.Log;

import com.getcapacitor.BridgeActivity;

/**
 * Dechord for Android.
 *
 * Two jobs beyond Capacitor's defaults:
 *
 * 1. Start the on-device proxy (MediaProxy) before the page loads. YouTube
 *    serves media and InnerTube answers only to requests carrying its own
 *    Origin/Referer, which a WebView cannot set on an XHR — and a phone has no
 *    extension to do it. The proxy adds them; the page talks to 127.0.0.1.
 * 2. Register the plugin that tells the page the proxy's port.
 * 3. Register DechordMediaPlugin, which drives the lock screen / notification
 *    media controls (PlaybackService).
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DechordProxyPlugin.class);
        registerPlugin(DechordMediaPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            MediaProxy.startProxy();
        } catch (Exception error) {
            // Without the proxy the app still browses; playback may be refused.
            Log.e("Dechord", "proxy failed to start: " + error);
        }

        // Back closes what the page has open first (shell/androidBack.ts: a menu,
        // the lyrics, the player, the drawer), then moves through history. On the
        // first screen it sends the app to the background instead of finishing the
        // activity, which would destroy the WebView and stop the music.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView web = getBridge() == null ? null : getBridge().getWebView();
                if (web == null) {
                    moveTaskToBack(true);
                    return;
                }
                web.evaluateJavascript("!!(window.__dechordBack && window.__dechordBack())", handled -> {
                    if ("true".equals(handled)) return;
                    if (web.canGoBack()) web.goBack();
                    else moveTaskToBack(true);
                });
            }
        });
    }

    @Override
    public void onDestroy() {
        MediaProxy.stopProxy();
        super.onDestroy();
    }
}
