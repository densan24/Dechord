package in.dechord.app;

import android.app.PendingIntent;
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
import com.google.android.gms.auth.api.identity.GetSignInIntentRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.identity.SignInClient;
import com.google.android.gms.auth.api.identity.SignInCredential;
import com.google.android.gms.common.api.ApiException;

import java.security.MessageDigest;
import java.util.Locale;

/**
 * Native Google sign-in for the Dechord account (Windows + Android).
 *
 * Google Play services opens Google's own screen and returns a Google ID token.
 * The web page exchanges it with Firebase Web Auth through signInWithCredential,
 * so both platforms get the same Firebase UID without a WebView sign-in or a
 * service-account key. Nothing here ever sees a password, and no YouTube OAuth
 * scope is requested: Dechord's own library sync does not need one.
 */
@CapacitorPlugin(name = "FirebaseAccount")
public class FirebaseAccountPlugin extends Plugin {

    private ActivityResultLauncher<IntentSenderRequest> signInLauncher;
    private PluginCall signingIn;

    @Override
    public void load() {
        signInLauncher = getBridge().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(), this::onSignIn);
    }

    private SignInClient client() {
        return Identity.getSignInClient(getContext());
    }

    /** Returns {idToken}, opening Google's screen when nobody is signed in. */
    @PluginMethod
    public void idToken(PluginCall call) {
        if (signingIn != null) {
            call.reject("Google's screen is already open", "SIGNING_IN");
            return;
        }
        signingIn = call;
        String audience = getContext().getString(R.string.default_web_client_id);
        GetSignInIntentRequest request = GetSignInIntentRequest.builder()
            .setServerClientId(audience)
            .build();
        client().getSignInIntent(request).addOnCompleteListener(task -> {
            if (!task.isSuccessful() || task.getResult() == null) {
                reject(call, "Google sign-in could not start", task.getException());
                return;
            }
            PendingIntent pending = task.getResult();
            try {
                signInLauncher.launch(new IntentSenderRequest.Builder(pending.getIntentSender()).build());
            } catch (Exception error) {
                reject(call, "Google's sign-in screen could not open", error);
            }
        });
    }

    private void onSignIn(ActivityResult result) {
        PluginCall call = signingIn;
        signingIn = null;
        if (call == null) return;
        if (result.getResultCode() == android.app.Activity.RESULT_CANCELED) {
            call.reject("Google sign-in was cancelled", "CANCELED");
            return;
        }
        try {
            SignInCredential credential = client().getSignInCredentialFromIntent(result.getData());
            String token = credential.getGoogleIdToken();
            if (token == null) {
                call.reject("Google did not return an ID token; check the OAuth client configuration", "NO_ID_TOKEN");
                return;
            }
            JSObject out = new JSObject();
            out.put("idToken", token);
            call.resolve(out);
        } catch (ApiException error) {
            String code = error.getStatusCode() == 12501 ? "CANCELED" : "FAILED";
            call.reject("Google sign-in failed: " + error.getStatusCode(), code);
        } catch (Exception error) {
            reject(call, "Google sign-in failed", error);
        }
    }

    private void reject(PluginCall call, String message, Exception error) {
        String detail = error == null ? "" : ": " + error.getMessage();
        call.reject(message + detail, "FAILED");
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
