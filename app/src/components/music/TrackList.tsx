import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { PrefetchLink } from '@/components/PrefetchLink';
import { PauseIcon, PlayIcon } from '@/components/icons/Transport';
import type { ArtistRef, Track } from '@/data/music/types';
import { usePlayer } from '@/state/player';
import { Artwork } from './Artwork';
import { ExplicitBadge } from './ExplicitBadge';
import { albumHref, artistHref, formatDuration } from './links';
import { playList, playTrack, prepareTrack, type ListContext } from './play';
import { isTrackRowCurrent } from './nowPlayingMatch';
import { ReorderHandle } from './PlaylistReorder';
import { PlayingIndicator } from './PlayingIndicator';
import { TrackMenu } from './TrackMenu';

type Variant = 'album' | 'playlist';

const ROW_HEIGHT: Record<Variant, number> = { album: 46, playlist: 54 };
/** Below this, plain rows: an album or a short playlist gains nothing from virtualizing. */
const VIRTUALIZE_FROM = 80;

interface TrackListProps {
  tracks: Track[];
  variant: Variant;
  /** Album artwork, for rows that have none of their own (album tracks). */
  fallbackArtwork?: string | null;
  /** The album's artists, credited when a track has none of its own. */
  fallbackArtists?: ArtistRef[];
  /** Called when the list nears its end, to load the next page of a long playlist. */
  onNearEnd?: () => void;
  /** Where the list comes from: playing a row queues the list from there. Without it, a row plays alone. */
  source?: ListContext['source'];
  /** Optional override when playing a filtered subset while queueing from the full list. */
  onPlayTrack?: (track: Track, index: number) => void;
  /** Reordering a playlist on this device (PlaylistPage owns the drag). */
  reorder?: {
    drag: { from: number; over: number } | null;
    grab: (event: ReactPointerEvent<HTMLElement>, index: number) => void;
    /** Moves a row one slot up or down, for the handle's arrow keys and buttons. */
    nudge: (index: number, delta: number) => void;
  };
}

/* Track lists (report §3 album rows, §14 playlist rows). */

const cell = 'flex h-full min-w-0 items-center';
// 396 / 274 / 274 / 141 at 1440px (report §14).
const playlistColumns = 'grid-cols-[minmax(0,36.5fr)_minmax(0,25.25fr)_minmax(0,25.25fr)_minmax(0,13fr)]';
// Artist and album: playlists only, and not below 768px.
const secondary = `${cell} pe-2.5 max-md:hidden`;
const tertiary = `${cell} pe-4 max-md:hidden`;
// A row from another catalogue with no YouTube Music song (yet) is dimmed.
const dimmed = 'group-data-unavailable/row:opacity-45';
/** Too small for a finger, which would open a page when it meant to play the row; the ⋯ menu leads there too. */
const link = 'text-inherit hover:underline group-data-current/row:text-primary pointer-coarse:pointer-events-none';

/**
 * A hairline on top of every row, hidden on hover and around the playing row;
 * a fill on hover, a stronger one for the playing row.
 */
const row = [
  'group/row relative grid items-center bg-transparent [contain:layout_style] hover:bg-tracklist-hover data-unavailable:cursor-default',
  'data-current:bg-[color-mix(in_srgb,var(--systemPrimary)_12%,transparent)]',
  'before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:border-t-[0.5px] before:border-t-divider',
  'hover:before:border-t-transparent data-current:before:border-t-transparent [&:hover+&]:before:border-t-transparent [&[data-current]+&]:before:border-t-transparent',
].join(' ');

const rowVariant: Record<Variant, string> = {
  album: 'h-[46px] grid-cols-[minmax(0,1fr)_auto] rounded-row [content-visibility:auto] [contain-intrinsic-size:auto_46px]',
  playlist: `h-[54px] ${playlistColumns} rounded-[12px] [content-visibility:auto] [contain-intrinsic-size:auto_54px] max-md:grid-cols-[minmax(0,1fr)_auto]`,
};

function Artists({ artists }: { artists: ArtistRef[] }) {
  return (
    <>
      {artists.map((artist, i) => {
        const href = artistHref(artist.id);
        return (
          <span key={`${artist.name}-${i}`}>
            {i > 0 && ', '}
            {href ? (
              <PrefetchLink to={href} className={link}>
                {artist.name}
              </PrefetchLink>
            ) : (
              artist.name
            )}
          </span>
        );
      })}
    </>
  );
}

const time: Record<Variant, string> = {
  album: 'relative justify-end pe-3 type-body tabular-nums',
  playlist: 'relative justify-end pe-[18px] type-body tabular-nums',
};

interface RowProps {
  track: Track;
  variant: Variant;
  position: number;
  fallbackArtwork: string | null | undefined;
  fallbackArtists?: ArtistRef[];
  source?: ListContext['source'];
  onPlayRow: () => void;
  /** Index in the playlist, for a reorder drag. */
  index: number;
  length: number;
  reorder?: TrackListProps['reorder'];
}

function Row({ track, variant, position, fallbackArtwork, fallbackArtists, source, onPlayRow, index, length, reorder }: RowProps) {
  const current = usePlayer((s) =>
    isTrackRowCurrent(s.nowPlaying, s.nowPlaying ? (s.queue[s.index]?.source ?? null) : null, track, {
      source,
      fallbackArtists,
    }),
  );
  const playing = usePlayer((s) => current && (s.status === 'playing' || s.status === 'buffering'));
  const togglePlay = usePlayer((s) => s.togglePlay);
  const unavailable = track.unavailable;
  // Only the playlist row draws the thumbnail; the album row's first cell is a number.
  const video = variant === 'playlist' && track.video === true;
  const onPlay = () => (unavailable ? undefined : current ? togglePlay() : onPlayRow());
  // A finger plays a row with one tap anywhere on it, as in the phone apps; a mouse still takes two clicks.
  const touched = useRef(false);
  const dragging = reorder?.drag?.from === index;
  const dropAt = reorder?.drag && reorder.drag.over === index && reorder.drag.from !== index;

  return (
    <div
      className={`${row} ${rowVariant[variant]} ${dragging ? 'opacity-40' : ''} ${
        dropAt ? 'before:border-t-2 before:border-t-key!' : ''
      }`}
      data-variant={variant}
      data-current={current || undefined}
      data-unavailable={unavailable}
      data-playlist-at={reorder ? index : undefined}
      data-dragging={dragging || undefined}
      title={unavailable === 'matching' ? 'Looking for this on YouTube Music…' : unavailable === 'missing' ? 'Not found on YouTube Music' : undefined}
      onPointerDown={(event) => (touched.current = event.pointerType === 'touch')}
      onClick={(event) => {
        if (touched.current && event.detail < 2 && !(event.target as Element).closest('a, button')) onPlay();
      }}
      onDoubleClick={() => !touched.current && onPlay()}
    >
      <div className={`${cell} gap-3`}>
        {reorder && (
          <ReorderHandle
            title={track.title}
            index={index}
            length={length}
            onGrab={reorder.grab}
            onNudge={reorder.nudge}
          />
        )}
        <div className={`relative grid shrink-0 place-items-center ${video ? 'w-[71px]' : 'w-10'}${variant === 'playlist' ? ' ms-[7px]' : ''}`}>
          {variant === 'playlist' ? (
            <>
              <Artwork
                src={track.thumbnail ?? fallbackArtwork ?? null}
                displayWidth={video ? 71 : 40}
                aspect={video ? 16 / 9 : 1}
                radius="var(--radius-artwork-small)"
              />
              {current && (
                // Android's 3-bar now-playing badge centered over the artwork.
                <PlayingIndicator
                  playing={playing}
                  className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 group-hover/row:invisible"
                />
              )}
            </>
          ) : (
            <span className="type-body text-secondary group-hover/row:invisible">
              {current ? (
                <PlayingIndicator playing={playing} plate={false} className="text-primary group-hover/row:invisible" />
              ) : (
                (track.index ?? position)
              )}
            </span>
          )}
          <button
            className={`absolute inset-0 grid place-items-center rounded-artwork-sm opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 group-data-unavailable/row:hidden ${
              variant === 'playlist' ? 'bg-lockup-hover text-white' : 'text-primary'
            }`}
            aria-label={playing ? `Pause ${track.title}` : `Play ${track.title}`}
            onClick={onPlay}
            disabled={!!unavailable}
          >
            {playing ? <PauseIcon size={variant === 'playlist' ? 18 : 16} /> : <PlayIcon size={variant === 'playlist' ? 18 : 16} />}
          </button>
        </div>
        <div
          className={`flex min-w-0 flex-col ${dimmed} group-data-[unavailable=matching]/row:animate-matching motion-reduce:group-data-[unavailable=matching]/row:animate-none`}
        >
          <div className="flex min-w-0 items-center">
            <span className="truncate type-body text-primary">{track.title}</span>
            {track.explicit && <ExplicitBadge />}
          </div>
          {/* A playlist has a column for the artist, except on a phone. */}
          {track.artists.length > 0 && (
            <div className={`truncate type-callout ${variant === 'playlist' ? 'md:hidden' : ''}`}>
              <Artists artists={track.artists} />
            </div>
          )}
        </div>
      </div>
      {variant === 'playlist' && (
        <>
          <div className={`${secondary} ${dimmed}`}>
            <span className="truncate type-body">
              <Artists artists={track.artists} />
            </span>
          </div>
          <div className={`${tertiary} ${dimmed}`}>
            <span className="truncate type-body">
              {track.album &&
                (albumHref(track.album.id) ? (
                  <PrefetchLink to={albumHref(track.album.id)!} className={link}>
                    {track.album.name}
                  </PrefetchLink>
                ) : (
                  track.album.name
                ))}
            </span>
          </div>
        </>
      )}
      <div className={`${cell} ${time[variant]} ${dimmed}`}>
        {/* The ⋯ button (TrackMenu) takes the time's place on hover, as Apple's rows do. A finger can't hover, so there it always has it. */}
        <span className={unavailable ? undefined : 'group-focus-within/row:invisible group-hover/row:invisible group-has-[[data-open]]/row:invisible pointer-coarse:invisible'}>
          {unavailable === 'missing' ? 'Not found' : formatDuration(track.durationSec)}
        </span>
        {!unavailable && (
          <TrackMenu
            track={prepareTrack(track, { fallbackArtwork, fallbackArtists, source })}
            source={source}
            className="absolute end-2.5 hidden size-7 place-items-center rounded-full text-key group-focus-within/row:grid group-hover/row:grid hover:bg-quinary data-open:grid pointer-coarse:grid pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
          />
        )}
      </div>
    </div>
  );
}

function Header() {
  return (
    <div className={`grid h-8 items-center ${playlistColumns} type-callout-emphasized text-secondary max-md:hidden`} aria-hidden="true">
      <div className={`${cell} gap-3 ps-[7px]`}>Song</div>
      <div className={secondary}>Artist</div>
      <div className={tertiary}>Album</div>
      <div className={`${cell} ${time.playlist}`}>Time</div>
    </div>
  );
}

/**
 * Album and playlist track lists (report §3, §14): hairline-divided rows,
 * hover fill, the number (or artwork) turning into a play button. Long lists
 * are virtualized against the page's scroll container (prompt §3).
 */
export function TrackList({ tracks, variant, fallbackArtwork, fallbackArtists, onNearEnd, source, onPlayTrack, reorder }: TrackListProps) {
  const playRow = (i: number) => {
    const track = tracks[i]!;
    if (onPlayTrack) return onPlayTrack(track, i);
    // Rows from another catalogue that found no YouTube Music song stay out of the queue.
    if (source) {
      const playable = tracks.filter((t) => !t.unavailable);
      return playList(playable, Math.max(0, playable.indexOf(track)), { source, fallbackArtwork, fallbackArtists });
    }
    playTrack(track.artists.length || !fallbackArtists ? track : { ...track, artists: fallbackArtists }, fallbackArtwork);
  };
  const container = useRef<HTMLDivElement>(null);
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null);
  useEffect(() => setScrollElement(document.getElementById('scrollable-page')), []);
  // Dragging a row needs every row in the DOM, so a reorder puts the list on
  // the plain path for the length of the drag; it returns to virtualized after.
  const virtual = tracks.length >= VIRTUALIZE_FROM && !reorder?.drag;

  const virtualizer = useVirtualizer({
    count: virtual ? tracks.length : 0,
    getScrollElement: () => scrollElement,
    estimateSize: () => ROW_HEIGHT[variant],
    overscan: 10,
    scrollMargin: container.current?.offsetTop ?? 0,
  });

  const items = virtual ? virtualizer.getVirtualItems() : [];
  const last = items[items.length - 1];
  useEffect(() => {
    if (!onNearEnd) return;
    if (virtual ? last && last.index >= tracks.length - 20 : true) onNearEnd();
  }, [last?.index, tracks.length, virtual, onNearEnd]);

  return (
    <div className="mx-(--body-gutter) type-callout text-secondary" data-variant={variant} role="table" aria-label="Songs" data-playlist-scroller={reorder ? '' : undefined}>
      {variant === 'playlist' && <Header />}
      <div ref={container}>
        {virtual ? (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {items.map((item) => (
              <div
                key={item.key}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  transform: `translate3d(0, ${item.start - virtualizer.options.scrollMargin}px, 0)`,
                }}
              >
                <Row
                  track={tracks[item.index]!}
                  variant={variant}
                  position={item.index + 1}
                  index={item.index}
                  length={tracks.length}
                  fallbackArtwork={fallbackArtwork}
                  fallbackArtists={fallbackArtists}
                  source={source}
                  onPlayRow={() => playRow(item.index)}
                  reorder={reorder}
                />
              </div>
            ))}
          </div>
        ) : (
          tracks.map((track, i) => (
            <Row
              key={`${track.videoId}-${i}`}
              track={track}
              variant={variant}
              position={i + 1}
              index={i}
              length={tracks.length}
              fallbackArtwork={fallbackArtwork}
              fallbackArtists={fallbackArtists}
              source={source}
              onPlayRow={() => playRow(i)}
              reorder={reorder}
            />
          ))
        )}
      </div>
    </div>
  );
}
