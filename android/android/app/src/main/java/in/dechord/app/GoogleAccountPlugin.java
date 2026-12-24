package in.dechord.app;

import android.accounts.Account;
import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.identity.RevokeAccessRequest;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The listener's Google account, for reading their YouTube playlists, likes and
 * subscriptions. Sign-in is Google's own screen, opened by Google Play services
 * (the route Google asks Android apps to use); Dechord never sees a password.
 *
 * What is kept: the account's address, name and picture. Not the access token:
 * it is asked for again before every request, which shows nothing while the
 * listener's consent stands, and it stays in this class. The page gets the
 * answers, never the token, because a debug build of Capacitor logs whatever
 * goes to the page. Consent itself is kept by Google Play services, so it
 * outlives a restart and ends when the listener takes it back.
 */
@CapacitorPlugin(name = "GoogleAccount")
public class GoogleAccountPlugin extends Plugin {

    /** Read-only: nothing Dechord does can change the YouTube account. */
    private static final String YOUTUBE = "https://www.googleapis.com/auth/youtube.readonly";
    private static final List<Scope> SCOPES = Arrays.asList(
        new Scope(YOUTUBE),
        new Scope("openid"),
        new Scope("https://www.googleapis.com/auth/userinfo.email"),
        new Scope("https://www.googleapis.com/auth/userinfo.profile")
    );

    private static final String EMAIL = "email";
    private static final String NAME = "name";
    private static final String PICTURE = "picture";
    /** Set while Google's screen is open, because Android may stop the app behind it. */
    private static final String ASKING = "asking";

    private final ExecutorService network = Executors.newCachedThreadPool();
    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall signingIn;

    @Override
    public void load() {
        consent = getBridge().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(), this::onConsent);
    }

    /**
     * Who is signed in, checked with Google rather than remembered:
     * {status: "out" | "in" | "expired" | "unchecked", account, problem}.
     * "unchecked" is an account Google couldn't be asked about just now.
     */
    @PluginMethod
    public void current(PluginCall call) {
        boolean interrupted = prefs().getBoolean(ASKING, false);
        String email = prefs().getString(EMAIL, null);
        if (signingIn != null || (email == null && !interrupted)) {
            call.resolve(state("out"));
            return;
        }
        authorize(request(email, false), new Granted() {
            @Override
            public void token(String token, AuthorizationResult result) {
                if (email != null) call.resolve(state("in"));
                else identify(token, call);
            }

            @Override
            public void refused(String problem, String detail) {
                if (email == null) {
                    prefs().edit().remove(ASKING).apply();
                    call.resolve(state("out"));
                } else {
                    JSObject out = state(GoogleProblem.SIGN_IN_NEEDED.equals(problem) ? "expired" : "unchecked");
                    out.put("problem", problem);
                    call.resolve(out);
                }
            }
        });
    }

    /** Opens Google's account and consent screen, and answers with the account once it is done. */
    @PluginMethod
    public void signIn(PluginCall call) {
        if (signingIn != null) {
            call.reject("Google's screen is already open", GoogleProblem.FAILED);
            return;
        }
        signingIn = call;
        client().authorize(request(null, true))
            .addOnSuccessListener(result -> {
                if (!result.hasResolution()) {
                    finish(result);
                    return;
                }
                prefs().edit().putBoolean(ASKING, true).apply();
                consent.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
            })
            .addOnFailureListener(this::failSignIn);
    }

    private void onConsent(ActivityResult result) {
        // Null when Android stopped the app behind Google's screen: the page has
        // started over, and current() finds out what was decided.
        if (signingIn == null) return;
        if (result.getResultCode() != Activity.RESULT_OK && result.getData() == null) {
            endSignIn(GoogleProblem.CANCELED, "Closed before it was finished");
            return;
        }
        try {
            finish(client().getAuthorizationResultFromIntent(result.getData()));
        } catch (Exception error) {
            failSignIn(error);
        }
    }

    private void finish(AuthorizationResult result) {
        String token = result.getAccessToken();
        // The consent screen lets each permission be refused on its own.
        if (token == null || !result.getGrantedScopes().contains(YOUTUBE)) {
            endSignIn(GoogleProblem.YOUTUBE_REFUSED, "YouTube was not allowed");
            return;
        }
        PluginCall call = signingIn;
        signingIn = null;
        identify(token, call);
    }

    private void failSignIn(Exception error) {
        endSignIn(problemOf(error), error.getMessage());
    }

    private void endSignIn(String problem, String detail) {
        PluginCall call = signingIn;
        signingIn = null;
        prefs().edit().remove(ASKING).apply();
        if (call != null) call.reject(detail == null ? problem : detail, problem);
    }

    /** Asks whose token this is, and keeps that: the answer from sign-in doesn't say. */
    private void identify(String token, PluginCall call) {
        network.execute(() -> {
            try {
                GoogleApi.Answer answer = GoogleApi.get(GoogleApi.USER_INFO, token);
                if (answer.status != 200) throw new IOException("userinfo answered " + answer.status);
                JSONObject person = new JSONObject(answer.body);
                prefs().edit()
                    .remove(ASKING)
                    .putString(EMAIL, person.getString("email"))
                    .putString(NAME, person.optString("name", person.getString("email")))
                    .putString(PICTURE, person.optString("picture", ""))
                    .apply();
                call.resolve(state("in"));
            } catch (IOException | JSONException error) {
                prefs().edit().remove(ASKING).apply();
                call.reject("Couldn't read the account: " + error.getMessage(), GoogleProblem.OFFLINE);
            }
        });
    }

    /** GETs one YouTube Data API address as the account: {status, body}. */
    @PluginMethod
    public void get(PluginCall call) {
        String url = call.getString("url", "");
        String email = prefs().getString(EMAIL, null);
        if (!GoogleApi.isAllowed(url)) {
            call.reject("Not a YouTube Data API address", GoogleProblem.FAILED);
        } else if (email == null) {
            call.reject("Nobody is signed in", GoogleProblem.SIGN_IN_NEEDED);
        } else {
            get(call, url, email, true);
        }
    }

    private void get(PluginCall call, String url, String email, boolean again) {
        authorize(request(email, false), new Granted() {
            @Override
            public void token(String token, AuthorizationResult result) {
                network.execute(() -> {
                    try {
                        GoogleApi.Answer answer = GoogleApi.get(url, token);
                        if (answer.status == 401 && again) {
                            // Play services still holds a token Google has stopped taking.
                            client().clearToken(ClearTokenRequest.builder().setToken(token).build())
                                .addOnCompleteListener(done -> get(call, url, email, false));
                            return;
                        }
                        JSObject out = new JSObject();
                        out.put("status", answer.status);
                        out.put("body", answer.body);
                        call.resolve(out);
                    } catch (IOException error) {
                        call.reject("Couldn't reach Google", GoogleProblem.OFFLINE);
                    }
                });
            }

            @Override
            public void refused(String problem, String detail) {
                call.reject(detail == null ? problem : detail, problem);
            }
        });
    }

    /**
     * Takes back the consent and forgets the account. {revoked: false} when
     * Google couldn't be told: this phone is signed out all the same, and
     * Google's own page still lists Dechord.
     */
    @PluginMethod
    public void signOut(PluginCall call) {
        String email = prefs().getString(EMAIL, null);
        prefs().edit().clear().apply();
        JSObject out = new JSObject();
        if (email == null) {
            out.put("revoked", true);
            call.resolve(out);
            return;
        }
        RevokeAccessRequest request = RevokeAccessRequest.builder().setAccount(accountOf(email)).setScopes(SCOPES).build();
        client().revokeAccess(request).addOnCompleteListener(done -> {
            out.put("revoked", done.isSuccessful());
            call.resolve(out);
        });
    }

    /** What the OAuth client in Google Cloud must name for this build: {packageName, sha1}. Neither is secret. */
    @PluginMethod
    public void identity(PluginCall call) {
        try {
            JSObject out = new JSObject();
            out.put("packageName", getContext().getPackageName());
            out.put("sha1", certificateSha1());
            call.resolve(out);
        } catch (Exception error) {
            call.reject("Couldn't read this app's certificate", GoogleProblem.FAILED);
        }
    }

    private String certificateSha1() throws Exception {
        SigningInfo signing = getContext().getPackageManager()
            .getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES).signingInfo;
        Signature[] signers = signing.getApkContentsSigners();
        return fingerprint(MessageDigest.getInstance("SHA-1").digest(signers[0].toByteArray()));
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

    // ---- Google Play services ---------------------------------------------

    private interface Granted {
        void token(String token, AuthorizationResult result);

        void refused(String problem, String detail);
    }

    /** A token without showing anything, or the reason there is none. */
    private void authorize(AuthorizationRequest request, Granted then) {
        client().authorize(request)
            .addOnSuccessListener(result -> {
                String token = result.getAccessToken();
                if (result.hasResolution() || token == null) then.refused(GoogleProblem.SIGN_IN_NEEDED, null);
                else if (!result.getGrantedScopes().contains(YOUTUBE)) then.refused(GoogleProblem.SIGN_IN_NEEDED, null);
                else then.token(token, result);
            })
            .addOnFailureListener(error -> then.refused(problemOf(error), error.getMessage()));
    }

    private AuthorizationRequest request(String email, boolean choose) {
        AuthorizationRequest.Builder builder = AuthorizationRequest.builder().setRequestedScopes(SCOPES);
        if (choose) builder.setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT);
        else if (email != null) builder.setAccount(accountOf(email));
        return builder.build();
    }

    private static Account accountOf(String email) {
        return new Account(email, "com.google");
    }

    private static String problemOf(Exception error) {
        int status = error instanceof ApiException ? ((ApiException) error).getStatusCode() : -1;
        return GoogleProblem.of(status, error.getMessage());
    }

    private AuthorizationClient client() {
        return Identity.getAuthorizationClient(getActivity());
    }

    // ---- What is kept -------------------------------------------------------

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("google-account", Context.MODE_PRIVATE);
    }

    private JSObject state(String status) {
        JSObject out = new JSObject();
        out.put("status", status);
        String email = prefs().getString(EMAIL, null);
        if (email != null && !"out".equals(status)) {
            JSObject account = new JSObject();
            account.put("email", email);
            account.put("name", prefs().getString(NAME, email));
            account.put("picture", prefs().getString(PICTURE, ""));
            out.put("account", account);
        }
        return out;
    }
}
