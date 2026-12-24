import { MoreHorizontal } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import { Menu, MenuItem } from '@/components/Menu';
import { DetailHeader, detailButton } from '@/components/music/DetailHeader';
import { playList, shuffleList } from '@/components/music/play';
import { EmptyState, LoadError, LoadMoreError, NeedsExtension } from '@/components/music/States';
import { TrackList } from '@/components/music/TrackList';
import { localPlaylistId } from '@/data/music/api';
import { usePlaylist, useYouTubeReady } from '@/data/music/queries';
import { useArtworkColor } from '@/lib/artworkColor';
import { usePageTint } from '@/lib/usePageTint';
import { openDeletePlaylist, openRenamePlaylist } from '@/shell/PlaylistDialog';
import { PlaylistSkeleton } from '@/skeletons/PageSkeletons';
import { detailFooter } from './pageStyles';

/** Rename and Delete, for a playlist kept on this device. */
function OwnPlaylistMenu({ playlistId, title }: { playlistId: string; title: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  return (
    <>
      <button
        className={detailButton.circle}
        aria-label={`More options for ${title}`}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
      >
        <MoreHorizontal size={18} strokeWidth={2.2} />
      </button>
      {anchor && (
        <Menu anchor={anchor} onClose={close} label={title}>
          <MenuItem onSelect={() => (close(), openRenamePlaylist(playlistId, title))}>Rename…</MenuItem>
          <MenuItem destructive onSelect={() => (close(), openDeletePlaylist(playlistId, title))}>
            Delete Playlist…
          </MenuItem>
        </Menu>
      )}
    </>
  );
}

/** A playlist (report §14): header, then the artwork track list, loading on as you scroll. */
export default function PlaylistPage() {
  const id = decodeURIComponent(useParams().id ?? '');
  const { missing } = useYouTubeReady();
  const playlist = usePlaylist(id);
  const header = playlist.data?.pages[0]?.header ?? null;
  usePageTint(useArtworkColor(header?.thumbnail));

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = playlist;
  const onNearEnd = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  const own = localPlaylistId(id);
  if (missing && !own) return <NeedsExtension />;
  if (playlist.isError && !playlist.data) return <LoadError error={playlist.error} onRetry={() => void playlist.refetch()} />;
  if (!playlist.data || !header) return <PlaylistSkeleton />;

  const tracks = playlist.data.pages.flatMap((page) => page.tracks);
  const context = { source: { title: header.title, type: 'playlist' as const, id } };
  return (
    <>
      <DetailHeader
        info={header}
        source={context.source}
        canPlay={tracks.length > 0}
        onPlay={() => playList(tracks, 0, context)}
        onShuffle={() => shuffleList(tracks, context)}
        extra={own ? <OwnPlaylistMenu playlistId={own} title={header.title} /> : null}
      />
      {own && !tracks.length && <EmptyState title="No songs yet" detail="Open a song’s menu and choose Add to playlist." />}
      {(tracks.length > 0 || !own) && <TrackList tracks={tracks} variant="playlist" onNearEnd={onNearEnd} source={context.source} />}
      {isFetchingNextPage && <div className="flex justify-center py-5 type-callout text-secondary">Loading more songs…</div>}
      {playlist.isFetchNextPageError && <LoadMoreError onRetry={() => void fetchNextPage()} />}
      <footer className={detailFooter}>
        <p>{header.meta}</p>
      </footer>
    </>
  );
}
