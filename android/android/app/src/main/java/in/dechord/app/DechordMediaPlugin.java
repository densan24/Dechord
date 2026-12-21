package in.dechord.app;

import android.Manifest;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Bridges the page's player to the phone's media controls (PlaybackService).
 *
 * page -> phone: update({title, artist, artworkUrl, playing, positionSec, durationSec}), clear()
 * phone -> page: "mediaAction" events {action: play|pause|next|previous|seekto, seekSec}
 */
@CapacitorPlugin(
        name = "DechordMedia",
        permissions = {
                @Permission(strings = {Manifest.permission.POST_NOTIFICATIONS}, alias = "notifications")
        })
public class DechordMediaPlugin extends Plugin {

    @Override
    public void load() {
        PlaybackService.setListener((action, seekSeconds) -> {
            JSObject event = new JSObject();
            event.put("action", action);
            event.put("seekSec", seekSeconds);
            notifyListeners("mediaAction", event, true);
        });
    }

    @PluginMethod
    public void update(PluginCall call) {
        PlaybackService.Snapshot snapshot = new PlaybackService.Snapshot();
        snapshot.title = call.getString("title", "");
        snapshot.artist = call.getString("artist", "");
        snapshot.artworkUrl = call.getString("artworkUrl");
        snapshot.playing = Boolean.TRUE.equals(call.getBoolean("playing", false));
        snapshot.positionMs = (long) (call.getDouble("positionSec", 0.0) * 1000);
        snapshot.durationMs = (long) (call.getDouble("durationSec", 0.0) * 1000);
        PlaybackService.update(getContext(), snapshot);
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        PlaybackService.clear(getContext());
        call.resolve();
    }

    /** Android 13+ hides the media card until the user allows notifications. */
    @PluginMethod
    public void ensurePermission(PluginCall call) {
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve();
            return;
        }
        requestPermissionForAlias("notifications", call, "permissionResult");
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) {
        call.resolve();
    }
}
