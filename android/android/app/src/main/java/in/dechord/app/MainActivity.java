package in.dechord.app;

import android.content.pm.ApplicationInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * Dechord for Android.
 *
 * The jobs beyond Capacitor's defaults:
 *
 * 1. Start the on-device proxy (MediaProxy) before the page loads. YouTube
 *    serves media and InnerTube answers only to requests carrying its own
 *    Origin/Referer, which a WebView cannot set on an XHR — and a phone has no
 *    extension to do it. The proxy adds them; the page talks to 127.0.0.1.
 * 2. Register the plugin that tells the page the proxy's port.
 * 3. Register DechordMediaPlugin, which drives the lock screen / notification
 *    media controls (PlaybackService).
 * 4. Register GoogleAccountPlugin, the optional YouTube account, and
 *    FirebaseAccountPlugin, the Dechord account shared with Windows.
 * 5. Register DechordSpotifyPlugin, Spotify's sign-in page and session
 *    cookie, the way the desktop hosts the same library code.
 */
public class MainActivity extends BridgeActivity {

    /** The font size the page is drawn at. */
    private float fontScale = 1;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DechordProxyPlugin.class);
        registerPlugin(DechordMediaPlugin.class);
        registerPlugin(GoogleAccountPlugin.class);
        registerPlugin(FirebaseAccountPlugin.class);
        registerPlugin(DechordSpotifyPlugin.class);
        super.onCreate(savedInstanceState);
        fontScale = getResources().getConfiguration().fontScale;
        // Capacitor turns this on for every build. Outside a debug build a cable
        // must not open the page, which can read the signed-in account's lists.
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        try {
            MediaProxy.startProxy();
        } catch (Exception error) {
            // Without the proxy the app still browses; playback may be refused.
            Log.e("Dechord", "proxy failed to start: " + error);
        }
        keepClearOfSystemBars();

        // Back closes what the page has open first (shell/androidBack.ts: a menu,
        // the lyrics, the player), then moves through history. On the first
        // screen it sends the app to the background instead of finishing the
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

    /** A WebView reads the phone's font size only when it is made; this one outlives a change of it (AndroidManifest.xml). */
    @Override
    public void onConfigurationChanged(Configuration now) {
        super.onConfigurationChanged(now);
        WebView web = getBridge() == null ? null : getBridge().getWebView();
        int zoom = Math.round(100 * now.fontScale);
        if (web != null && zoom > 0 && now.fontScale != fontScale) web.getSettings().setTextZoom(zoom);
        fontScale = now.fontScale;
    }

    /**
     * From Android 15 an app is drawn under the status and navigation bars and
     * the keyboard whether it asks or not, and a WebView tells its page about
     * them only in recent versions. Padding the page's parent keeps the tabs
     * above the three buttons or the gesture bar on all of them. Before 15 the
     * system leaves that room itself.
     */
    private void keepClearOfSystemBars() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return;
        View content = findViewById(android.R.id.content);
        content.setBackgroundColor(Color.BLACK);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), content);
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
            Insets room = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(room.left, room.top, room.right, room.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    @Override
    public void onDestroy() {
        MediaProxy.stopProxy();
        super.onDestroy();
    }
}
