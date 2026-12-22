import { useEffect, useRef } from 'react';
import { BackwardIcon, ForwardIcon, PlayPauseIcon } from '@/components/icons/Transport';
import { ExplicitBadge } from '@/components/music/ExplicitBadge';
import { VideoSurface } from '@/components/music/VideoSurface';
import { PillLoader } from '@/components/PillLoader';
import { sizedArtwork } from '@/lib/artwork';
import { usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import { useHasVideo } from '@/state/video';
import { preloadFullScreenPlayer } from './fullScreenLoader';
import { useScrubber } from './useScrubber';
import { useSwipe } from './useSwipe';
import { useVersionSwitching } from './VersionSheen';

const button =
  'grid size-11 shrink-0 place-items-center rounded-full text-primary transition-[scale,opacity] duration-100 ease-in active:scale-90 disabled:opacity-35';

/** The song's progress along the bar's foot; drawn from the media clock, not React state. */
function Progress({ paused }: { paused: boolean }) {
  const { bar } = useScrubber(paused);
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-0 h-0.5 overflow-hidden rounded-pill bg-quinary" aria-hidden="true">
      <div ref={bar} className="size-full origin-left [transform:scaleX(0)] bg-secondary" />
    </div>
  );
}

/**
 * The phone's player while browsing: artwork, names, previous, play/pause and
 * next over a progress line. A tap or a swipe up opens the full player, a
 * swipe left or right skips (BitChord's MiniPlayer). It reads the one player
 * store, so it stays in step with the full player and the lock screen.
 */
export function MiniPlayer() {
  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const explicit = usePlayer((s) => {
    const entry = s.queue[s.index]?.track;
    return entry && entry.videoId === s.nowPlaying?.videoId ? entry.explicit : false;
  });
  const playing = usePlayer((s) => s.status === 'playing');
  const statusLoading = usePlayer((s) => s.status === 'loading' || s.status === 'buffering');
  const { switching } = useVersionSwitching();
  const loading = statusLoading || switching;
  const hasNext = usePlayer((s) => s.index + 1 < s.queue.length || s.repeat !== 'off' || (s.autoplay && s.index >= 0));
  const prevPulse = usePlayer((s) => s.prevPulse);
  const nextPulse = usePlayer((s) => s.nextPulse);
  const setFullScreen = useUi((s) => s.setFullScreen);
  const covered = useUi((s) => s.fullScreenPhase === 'open');
  const slide = useRef<HTMLDivElement>(null);
  const hasTrack = nowPlaying !== null;
  const video = useHasVideo(nowPlaying?.videoId);

  // The full player's code, fetched before the first tap asks for it.
  useEffect(() => {
    if (!hasTrack) return;
    const timer = window.setTimeout(() => void preloadFullScreenPlayer(), 800);
    return () => window.clearTimeout(timer);
  }, [hasTrack]);

  const open = () => setFullScreen(true);
  const swipe = useSwipe({
    left: hasNext ? () => usePlayer.getState().next() : undefined,
    right: () => usePlayer.getState().previous(),
    up: open,
    move: (dx, dy) => {
      const el = slide.current;
      if (!el) return;
      el.style.transition = dx || dy ? 'none' : 'translate 0.3s var(--spring-soft)';
      el.style.translate = dx || dy ? `${dx * 0.5}px ${dy * 0.25}px` : '';
    },
  });

  if (!nowPlaying) return null;
  const { title, artist, artworkUrl } = nowPlaying;

  return (
    <div
      data-player-pill
      data-mini-player
      className={`glass-pill absolute inset-x-2 bottom-[calc(env(safe-area-inset-bottom,0px)+8px)] z-[calc(var(--z-web-chrome)-2)] flex h-(--mini-player-height) touch-none items-center rounded-[14px] pr-0.5 pl-1.5 select-none ${covered ? 'pointer-events-none invisible' : 'pointer-events-auto'}`}
      role="region"
      aria-label="Player"
      onPointerEnter={() => void preloadFullScreenPlayer()}
      {...swipe}
    >
      <div ref={slide} className="flex min-w-0 flex-1">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[8px] text-left"
          aria-label={title ? `Open player: ${title}${artist ? ` by ${artist}` : ''}` : 'Open player'}
          onClick={open}
        >
          {/* A music video plays here in small, at 16:9, as in the desktop pill. */}
          <span data-pill-artwork data-mini-art className={`relative h-10 shrink-0 overflow-hidden rounded-[8px] ${video ? 'w-[71px] bg-black' : 'w-10 bg-joe'}`}>
            {artworkUrl && (
              <img
                key={artworkUrl}
                src={sizedArtwork(artworkUrl, 40)}
                alt=""
                referrerPolicy="no-referrer"
                decoding="async"
                className="size-full object-cover opacity-0 transition-opacity duration-200 data-loaded:opacity-100"
                onLoad={(e) => e.currentTarget.setAttribute('data-loaded', '')}
              />
            )}
            <VideoSurface mode="mini" className={`absolute inset-0 transition-opacity duration-300 ${video ? 'opacity-100' : 'opacity-0'}`} />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="flex min-w-0 items-center">
              <span className="truncate type-body-emphasized">{title || 'Loading…'}</span>
              {explicit && <ExplicitBadge size={11} />}
            </span>
            {artist && <span className="truncate type-callout text-secondary">{artist}</span>}
          </span>
        </button>
      </div>
      <button type="button" className={button} aria-label="Previous" onClick={() => usePlayer.getState().previous()}>
        <BackwardIcon size={28} pulse={prevPulse} />
      </button>
      <button type="button" className={button} aria-label={loading ? 'Loading' : playing ? 'Pause' : 'Play'} onClick={() => usePlayer.getState().togglePlay()}>
        {loading ? <PillLoader size={22} /> : <PlayPauseIcon playing={playing} size={32} />}
      </button>
      <button type="button" className={button} disabled={!hasNext} aria-label="Next" onClick={() => usePlayer.getState().next()}>
        <ForwardIcon size={28} pulse={nextPulse} />
      </button>
      <Progress paused={covered} />
    </div>
  );
}
