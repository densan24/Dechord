package in.dechord.app;

import android.app.Activity;
import android.graphics.Color;

import androidx.appcompat.app.AppCompatActivity;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Spotify sign-in for the phone, in a WebView of the app's own: the same
 * accounts.spotify.com login the desktop app opens in its sign-in window
 * (windows.ts), but here the page's cookies land in this app's CookieManager,
 * which DechordSpotifyPlugin reads the `sp_dc` session from. The password is
 * typed into Spotify's page, never into Dechord.
 *
 * The activity finishes as soon as the session cookie is in the jar, which is
 * how the desktop's sign-in window is left too (the watcher there watches for
 * new cookies; here the page finishing is the cue).
 */
public class SpotifySignInActivity extends AppCompatActivity {

    private static final String LOGIN =
        "https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F";
    private static final String WEB_PLAYER = "https://open.spotify.com";

    private WebView web;
    private boolean done;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setBackgroundColor(Color.BLACK);

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.parseColor("#FF121216"));
        int pad = Math.round(8 * getResources().getDisplayMetrics().density);
        bar.setPadding(pad, pad, pad, pad);

        Button close = new Button(this);
        close.setText("✕");
        close.setTextColor(Color.WHITE);
        close.setBackgroundColor(Color.TRANSPARENT);
        close.setOnClickListener(clicked -> finishCancelled());
        bar.addView(close);

        TextView title = new TextView(this);
        title.setText(R.string.spotify_sign_in);
        title.setTextColor(Color.WHITE);
        title.setTextSize(17);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        titleParams.leftMargin = pad;
        title.setLayoutParams(titleParams);
        bar.addView(title);
        column.addView(bar);

        web = new WebView(this);
        web.setLayoutParams(new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                CookieManager.getInstance().flush();
                if (hasSession()) finishSignedIn();
            }
        });
        column.addView(web);
        setContentView(column);
        web.loadUrl(LOGIN);
    }

    private boolean hasSession() {
        String all = CookieManager.getInstance().getCookie(WEB_PLAYER);
        return all != null && all.contains("sp_dc=");
    }

    private void finishSignedIn() {
        if (done) return;
        done = true;
        setResult(Activity.RESULT_OK);
        finish();
    }

    private void finishCancelled() {
        if (done) return;
        done = true;
        setResult(Activity.RESULT_CANCELED);
        finish();
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else finishCancelled();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.setWebViewClient(new WebViewClient());
            web.destroy();
        }
        super.onDestroy();
    }
}
