import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '@/state/player';

/**
 * Spotify Canvas as the full-screen player's backdrop, the way Spotify's own
 * phone app puts it behind Now Playing: the track's few-second loop fills
 * the screen under a dimming scrim, fades in once it can actually play (the
 * artwork mesh stays behind it until then, and if it never plays), loops
 * muted, and pauses with the music. The caller gates it (signed in, the
 * Canvas setting on, not metered, no reduced motion — useCanvas) and keeps
 * it out of video theater, where the picture itself is the backdrop.
 */
export function FullScreenCanvas({ url }: { url: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  useEffect(() => setReady(false), [url]);
  useEffect(() => {
    const el = video.current;
    if (!el || !ready) return;
    if (playing) void el.play().catch(() => undefined);
    else el.pause();
  }, [playing, ready]);
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden opacity-0 transition-opacity duration-600 data-ready:opacity-100"
      data-ready={ready || undefined}
      aria-hidden="true"
    >
      <video
        ref={video}
        key={url}
        className="size-full object-cover"
        src={url}
        muted
        loop
        playsInline
        preload="auto"
        onCanPlay={() => setReady(true)}
        onError={() => setReady(false)}
      />
      {/* Keeps the title block, seek line and transport legible over the clip. */}
      <div className="absolute inset-0 bg-black/35 [background-image:linear-gradient(to_top,rgb(0_0_0/0.6),transparent_55%)]" />
    </div>
  );
}
