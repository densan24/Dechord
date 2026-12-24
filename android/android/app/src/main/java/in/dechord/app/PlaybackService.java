package in.dechord.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * The phone's "now playing" surface: lock screen, notification shade, quick
 * settings media card, Bluetooth/headset buttons.
 *
 * The audio itself still plays inside the WebView (the page owns the engine).
 * This service only (a) holds a MediaSession so Android shows and routes media
 * controls, and (b) runs as a foreground service so the process isn't frozen
 * when the screen turns off. Button presses are forwarded to the page through
 * {@link ActionListener}, which calls the same player functions the in-app
 * buttons do.
 */
public class PlaybackService extends Service {

    private static final String TAG = "DechordMedia";
    private static final String CHANNEL_ID = "dechord_playback";
    private static final int NOTIFICATION_ID = 4107;

    /**
     * How long a pause keeps the service in the foreground. Leaving it at once
     * let Android freeze the app a moment after the screen went off, and Play on
     * the lock screen then had nobody to reach. Ten minutes is what Android's
     * own media library (Media3) allows a paused player.
     */
    private static final long PAUSED_FOREGROUND_MS = 10 * 60 * 1000L;

    static final String ACTION_PLAY = "in.dechord.app.PLAY";
    static final String ACTION_PAUSE = "in.dechord.app.PAUSE";
    static final String ACTION_NEXT = "in.dechord.app.NEXT";
    static final String ACTION_PREVIOUS = "in.dechord.app.PREVIOUS";

    /** Receives button presses; set by DechordMediaPlugin while the page is alive. */
    public interface ActionListener {
        void onAction(String action, double seekSeconds);
    }

    /** What the page last told us. */
    public static final class Snapshot {
        String title = "";
        String artist = "";
        String artworkUrl = null;
        boolean playing = false;
        long positionMs = 0;
        long durationMs = 0;
        float rate = 1f;
    }

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static volatile ActionListener listener;
    private static Snapshot latest;
    private static PlaybackService instance;

    private MediaSession session;
    private boolean foreground = false;
    private Bitmap artwork;
    private String artworkFor;

    /** The pause has gone on long enough: the card stays, but can be swiped away. */
    private final Runnable leaveForeground = () -> {
        Snapshot s = latest;
        if (!foreground || s == null || s.playing) return;
        stopForeground(STOP_FOREGROUND_DETACH);
        foreground = false;
        getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, buildNotification(s));
    };

    // ---- Entry points used by the plugin (any thread) -----------------------------------

    public static void setListener(ActionListener next) {
        listener = next;
    }

    /** Stops forwarding to [mine], unless a newer page has taken over already. */
    public static void removeListener(ActionListener mine) {
        if (listener == mine) listener = null;
    }

    public static void update(final Context context, final Snapshot snapshot) {
        final Context app = context.getApplicationContext();
        MAIN.post(() -> {
            latest = snapshot;
            if (instance != null) {
                instance.render();
                return;
            }
            try {
                app.startForegroundService(new Intent(app, PlaybackService.class));
            } catch (Exception error) {
                // Android refuses a foreground start from the background; the next
                // update from the foreground app will succeed.
                Log.w(TAG, "could not start playback service: " + error);
            }
        });
    }

    public static void clear(final Context context) {
        final Context app = context.getApplicationContext();
        MAIN.post(() -> {
            latest = null;
            if (instance != null) instance.shutdown();
        });
    }

    // ---- Service lifecycle ---------------------------------------------------------------

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "Playback", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);

        session = new MediaSession(this, "Dechord");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { forward("play", 0); }
            @Override public void onPause() { forward("pause", 0); }
            @Override public void onSkipToNext() { forward("next", 0); }
            @Override public void onSkipToPrevious() { forward("previous", 0); }
            @Override public void onSeekTo(long positionMs) { forward("seekto", positionMs / 1000.0); }
        });
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (action != null) {
            switch (action) {
                case ACTION_PLAY: forward("play", 0); break;
                case ACTION_PAUSE: forward("pause", 0); break;
                case ACTION_NEXT: forward("next", 0); break;
                case ACTION_PREVIOUS: forward("previous", 0); break;
                default: break;
            }
            return START_NOT_STICKY;
        }
        if (latest == null) {
            // Started with nothing to show: still owe Android a foreground notification.
            startForegroundCompat(baseBuilder().setContentTitle("Dechord").build());
            shutdown();
            return START_NOT_STICKY;
        }
        render();
        return START_NOT_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // The page dies with the task, so there is nothing left to control.
        latest = null;
        shutdown();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        MAIN.removeCallbacks(leaveForeground);
        if (session != null) {
            session.setActive(false);
            session.release();
            session = null;
        }
        instance = null;
        super.onDestroy();
    }

    // ---- Rendering -----------------------------------------------------------------------

    private static void forward(String action, double seekSeconds) {
        ActionListener target = listener;
        if (target != null) target.onAction(action, seekSeconds);
    }

    private void render() {
        final Snapshot s = latest;
        if (s == null || session == null) {
            shutdown();
            return;
        }

        if (s.artworkUrl == null) {
            artwork = null;
            artworkFor = null;
        } else if (!s.artworkUrl.equals(artworkFor)) {
            artwork = null;
            artworkFor = s.artworkUrl;
            fetchArtwork(s.artworkUrl);
        }

        MediaMetadata.Builder meta = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, s.title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, s.artist)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, s.durationMs > 0 ? s.durationMs : -1);
        if (artwork != null) meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork);
        session.setMetadata(meta.build());

        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
                | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO;
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(actions)
                .setState(s.playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        s.positionMs, s.playing ? s.rate : 0f)
                .build());
        session.setActive(true);

        Notification notification = buildNotification(s);
        // The service is started with startForegroundService(): Android 12+
        // crashes (ForegroundServiceDidNotStartInTimeException) unless
        // startForeground() runs within 5s — so even the paused path must
        // start first; a pause that lasts leaves the foreground later.
        startForegroundCompat(notification);
        MAIN.removeCallbacks(leaveForeground);
        if (!s.playing && foreground) MAIN.postDelayed(leaveForeground, PAUSED_FOREGROUND_MS);
    }

    private Notification.Builder baseBuilder() {
        return new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
    }

    private Notification buildNotification(Snapshot s) {
        Intent open = new Intent(this, MainActivity.class)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent content = PendingIntent.getActivity(
                this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification.Builder builder = baseBuilder()
                .setContentTitle(s.title)
                .setContentText(s.artist)
                .setContentIntent(content)
                .setOnlyAlertOnce(true)
                .setOngoing(s.playing)
                .addAction(action(android.R.drawable.ic_media_previous, "Previous", ACTION_PREVIOUS, 1))
                .addAction(s.playing
                        ? action(android.R.drawable.ic_media_pause, "Pause", ACTION_PAUSE, 2)
                        : action(android.R.drawable.ic_media_play, "Play", ACTION_PLAY, 3))
                .addAction(action(android.R.drawable.ic_media_next, "Next", ACTION_NEXT, 4))
                .setStyle(new Notification.MediaStyle()
                        .setMediaSession(session.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));
        if (artwork != null) builder.setLargeIcon(artwork);
        return builder.build();
    }

    private Notification.Action action(int icon, String title, String intentAction, int requestCode) {
        Intent intent = new Intent(this, PlaybackService.class).setAction(intentAction);
        PendingIntent pending = PendingIntent.getService(
                this, requestCode, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), title, pending).build();
    }

    private void startForegroundCompat(Notification notification) {
        try {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            foreground = true;
        } catch (Exception error) {
            // e.g. resuming from a background where Android forbids a new foreground start.
            Log.w(TAG, "startForeground refused: " + error);
            getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, notification);
        }
    }

    private void shutdown() {
        MAIN.removeCallbacks(leaveForeground);
        stopForeground(STOP_FOREGROUND_REMOVE);
        foreground = false;
        getSystemService(NotificationManager.class).cancel(NOTIFICATION_ID);
        stopSelf();
    }

    private void fetchArtwork(final String url) {
        new Thread(() -> {
            Bitmap bitmap = null;
            try {
                HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(8000);
                try (InputStream input = connection.getInputStream()) {
                    bitmap = BitmapFactory.decodeStream(input);
                }
            } catch (Exception error) {
                Log.w(TAG, "artwork failed: " + error);
            }
            final Bitmap result = bitmap;
            MAIN.post(() -> {
                if (result != null && url.equals(artworkFor)) {
                    artwork = result;
                    if (latest != null) render();
                }
            });
        }, "dechord-artwork").start();
    }
}
