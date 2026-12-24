package in.dechord.app;

import android.Manifest;
import android.content.Context;
import android.database.ContentObserver;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Window;
import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Bridges the page's player to the phone: its media controls (PlaybackService),
 * its media volume, and keeping the screen on for lyrics.
 *
 * page -> phone: update({title, artist, artworkUrl, playing, positionSec, durationSec, rate}), clear(),
 *                getVolume(), setVolume({level: 0..1}), keepScreenOn({on})
 * phone -> page: "mediaAction" events {action: play|pause|next|previous|seekto, seekSec},
 *                "volumeChanged" events {volume, max} (hardware keys included)
 */
@CapacitorPlugin(
        name = "DechordMedia",
        permissions = {
                @Permission(strings = {Manifest.permission.POST_NOTIFICATIONS}, alias = "notifications")
        })
public class DechordMediaPlugin extends Plugin {

    private ContentObserver volumeObserver;
    private int lastVolume = -1;
    private PlaybackService.ActionListener actions;

    @Override
    public void load() {
        // The volume keys and the system's own slider write to Settings.System.
        volumeObserver = new ContentObserver(new Handler(Looper.getMainLooper())) {
            @Override
            public void onChange(boolean selfChange) {
                JSObject state = volumeState();
                int volume = state.optInt("volume", -1);
                if (volume == lastVolume) return;
                lastVolume = volume;
                notifyListeners("volumeChanged", state);
            }
        };
        getContext().getContentResolver().registerContentObserver(Settings.System.CONTENT_URI, true, volumeObserver);

        actions = (action, seekSeconds) -> {
            JSObject event = new JSObject();
            event.put("action", action);
            event.put("seekSec", seekSeconds);
            // Not kept for later: a press nobody heard must not go off when the page next loads.
            notifyListeners("mediaAction", event);
        };
        PlaybackService.setListener(actions);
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
        snapshot.rate = call.getDouble("rate", 1.0).floatValue();
        PlaybackService.update(getContext(), snapshot);
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        PlaybackService.clear(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getVolume(PluginCall call) {
        call.resolve(volumeState());
    }

    /** Sets the phone's media volume, quietly (no system volume panel). */
    @PluginMethod
    public void setVolume(PluginCall call) {
        Double level = call.getDouble("level");
        if (level == null) {
            call.reject("level is required");
            return;
        }
        AudioManager audio = audioManager();
        int max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        int step = (int) Math.round(Math.max(0, Math.min(1, level)) * max);
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, step, 0);
        call.resolve(volumeState());
    }

    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (volumeObserver != null) getContext().getContentResolver().unregisterContentObserver(volumeObserver);
        volumeObserver = null;
        // The page is gone, and the music with it: no card whose buttons do nothing.
        PlaybackService.removeListener(actions);
        PlaybackService.clear(getContext());
    }

    private AudioManager audioManager() {
        return (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    private JSObject volumeState() {
        AudioManager audio = audioManager();
        JSObject state = new JSObject();
        state.put("volume", audio.getStreamVolume(AudioManager.STREAM_MUSIC));
        state.put("max", audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
        return state;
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
