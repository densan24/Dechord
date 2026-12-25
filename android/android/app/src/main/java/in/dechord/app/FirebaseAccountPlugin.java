package in.dechord.app;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.Scopes;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Task;

import java.security.MessageDigest;
import java.util.Locale;

/**
 * Native Google sign-in for the Dechord account (Windows + Android).
 *
 * Google Play services opens Google's own screen and returns an ID token. The
 * web page exchanges it with Firebase Web Auth through signInWithCredential,
 * so both platforms get the same Firebase UID without a WebView sign-in or a
 * service-account key. Nothing here ever sees a password.
 */
@CapacitorPlugin(name = "FirebaseAccount")
public class FirebaseAccountPlugin extends Plugin {

    private ActivityResultLauncher<Intent> signInLauncher;
    private PluginCall signingIn;

    @Override
    public void load() {
        signInLauncher = getBridge().registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(), this::onSignIn);
    }

    private GoogleSignInOptions options() {
        String audience = getContext().getString(R.string.default_web_client_id);
        return new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestIdToken(audience)
            .requestEmail()
            .requestScopes(new Scope("https://www.googleapis.com/auth/youtube.readonly"))
            .build();
    }

    private GoogleSignInClient client() {
        return GoogleSignIn.getClient(getContext(), options());
    }

    /** Returns {idToken}, opening Google's screen when nobody is signed in. */
    @PluginMethod
    public void idToken(PluginCall call) {
        GoogleSignInAccount existing = GoogleSignIn.getLastSignedInAccount(getContext());
        if (existing != null && existing.getIdToken() != null) {
            answer(call, existing);
            return;
        }
        if (existing != null) {
            // The cached ID token expires after an hour; Play services mints a fresh one silently.
            client().silentSignIn().addOnCompleteListener(task -> {
                if (task.isSuccessful() && task.getResult() != null && task.getResult().getIdToken() != null) {
                    answer(call, task.getResult());
                } else {
                    ask(call);
                }
            });
            return;
        }
        ask(call);
    }

    private void ask(PluginCall call) {
        if (signingIn != null) {
            call.reject("Google's screen is already open", "SIGNING_IN");
            return;
        }
        signingIn = call;
        signInLauncher.launch(client().getSignInIntent());
    }

    private void onSignIn(ActivityResult result) {
        PluginCall call = signingIn;
        signingIn = null;
        if (call == null) return;
        Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(result.getData());
        try {
            answer(call, task.getResult(ApiException.class));
        } catch (ApiException error) {
            String code = error.getStatusCode() == 12501 ? "CANCELED" : "FAILED";
            call.reject("Google sign-in failed: " + error.getStatusCode(), code);
        } catch (Exception error) {
            call.reject("Google sign-in failed", "FAILED");
        }
    }

    private void answer(PluginCall call, GoogleSignInAccount account) {
        String token = account == null ? null : account.getIdToken();
        if (token == null) {
            call.reject("Google did not return an ID token; check the OAuth client configuration", "NO_ID_TOKEN");
            return;
        }
        JSObject out = new JSObject();
        out.put("idToken", token);
        call.resolve(out);
    }

    /** Forgets Google's consent on this phone; Dechord's account data in the cloud is kept. */
    @PluginMethod
    public void signOut(PluginCall call) {
        client().signOut().addOnCompleteListener(done -> {
            JSObject out = new JSObject();
            out.put("ok", done.isSuccessful());
            call.resolve(out);
        });
    }

    /** The package and certificate a Firebase/Google OAuth client has to name (neither is secret). */
    @PluginMethod
    public void identity(PluginCall call) {
        JSObject out = new JSObject();
        out.put("packageName", getContext().getPackageName());
        try {
            PackageManager manager = getContext().getPackageManager();
            SigningInfo info = manager.getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES).signingInfo;
            Signature[] certs = info != null ? (info.hasMultipleSigners() ? info.getApkContentsSigners() : info.getSigningCertificateHistory()) : new Signature[0];
            if (certs.length > 0) {
                MessageDigest digest = MessageDigest.getInstance("SHA-1");
                byte[] hash = digest.digest(certs[0].toByteArray());
                StringBuilder hex = new StringBuilder();
                for (byte b : hash) hex.append(String.format(Locale.ROOT, "%02X", b));
                out.put("sha1", hex.toString());
            }
        } catch (Exception ignored) {
            // Identity is diagnostic only.
        }
        call.resolve(out);
    }
}
