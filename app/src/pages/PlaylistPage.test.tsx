// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HeaderInfo, Track } from '@/data/music/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockPlayList = vi.fn();
const mockShuffleList = vi.fn();

vi.mock('@/components/music/play', () => ({
  playList: (...args: unknown[]) => mockPlayList(...args),
  shuffleList: (...args: unknown[]) => mockShuffleList(...args),
  prepareTracks: (tracks: Track[]) => tracks,
}));

vi.mock('@/data/music/queries', () => ({
  drainPlaylist: async () => [],
  useMoveTrackInPlaylist: () => ({ mutate: vi.fn() }),
  useSignedIn: () => true,
  usePlaylistOptions: () => ({ isPending: false, isError: false, data: [] }),
  useAddToPlaylist: () => ({ mutate: vi.fn() }),
  useYouTubeReady: () => ({ missing: false }),
  usePlaylist: () => ({
    data: { pages: [{ header: header(), tracks: tracks() }] },
    hasNextPage: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    fetchNextPage: vi.fn(),
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/data/music/api', () => ({
  localPlaylistId: () => null,
}));

vi.mock('@/lib/artworkColor', () => ({ useArtworkColor: () => null }));

vi.mock('@/lib/usePageTint', () => ({
  usePageTint: () => undefined,
  useArtistIconColor: () => null,
  useIsDarkTheme: () => true,
}));

vi.mock('@/components/music/DetailHeader', () => ({
  detailButton: { circle: '' },
  DetailHeader: ({ rightActions, onPlay }: { rightActions?: React.ReactNode; onPlay?: () => void }) => (
    <div data-testid="header">
      <button data-testid="play" onClick={onPlay} />
      {rightActions}
    </div>
  ),
}));

// The real list is virtualized against the page scroller and pulls in the menu;
// this stands in for it, exposing the rows it is handed.
vi.mock('@/components/music/TrackList', () => ({
  TrackList: ({
    tracks,
    onPlayTrack,
    reorder,
  }: {
    tracks: Track[];
    onPlayTrack?: (track: Track, index: number) => void;
    reorder?: unknown;
  }) => (
    <div data-testid="list" data-reorder={reorder ? 'on' : 'off'}>
      {tracks.map((t, i) => (
        <button key={t.videoId} data-row={t.videoId} onClick={() => onPlayTrack?.(t, i)} />
      ))}
    </div>
  ),
}));

vi.mock('@/components/music/PlaylistReorder', () => ({
  usePlaylistReorder: () => ({ drag: null, grab: vi.fn() }),
}));

vi.mock('@/shell/PlaylistDialog', () => ({
  openDeletePlaylist: vi.fn(),
  openRenamePlaylist: vi.fn(),
}));

import PlaylistPage from './PlaylistPage';

const header = (): HeaderInfo => ({
  title: 'Road Trip',
  subtitle: 'Playlist',
  meta: '3 songs',
  description: null,
  thumbnail: null,
  artists: [],
  explicit: false,
  library: null,
});

const track = (videoId: string, title: string, artist: string): Track => ({
  videoId,
  title,
  artists: [{ name: artist, id: null }],
  album: null,
  durationSec: 200,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
});

const tracks = (): Track[] => [
  track('v1', 'Zebra', 'Alpha'),
  track('v2', 'Mango', 'Beta'),
  track('v3', 'Apple', 'Gamma'),
];

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  mockPlayList.mockClear();
  mockShuffleList.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render() {
  act(() => {
    root.render(
      <MemoryRouter initialEntries={['/playlist/PL_TEST']}>
        <Routes>
          <Route path="/playlist/:id" element={<PlaylistPage />} />
        </Routes>
      </MemoryRouter>,
    );
  });
}

const rows = () => [...host.querySelectorAll<HTMLButtonElement>('[data-row]')].map((b) => b.dataset.row);

describe('a playlist page has the album page’s Order and Search controls', () => {
  it('sorts the list from the Order menu', () => {
    render();
    expect(rows()).toEqual(['v1', 'v2', 'v3']);

    const sort = host.querySelector<HTMLButtonElement>('button[aria-label="Sort playlist"]')!;
    expect(sort).not.toBeNull();
    act(() => sort.click());
    const options = [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    expect(options.map((o) => o.textContent?.trim())).toEqual([
      'Default order',
      'Alphabetical (A to Z)',
      'Alphabetical (Z to A)',
      'Reverse order',
    ]);
    act(() => options[1]!.click());
    expect(rows()).toEqual(['v3', 'v2', 'v1']);
  });

  it('filters by title, artist or album, and plays the whole list from the row it was asked for', () => {
    render();
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Search playlist"]')!.click());
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Filter songs in playlist"]')!;
    const setValue = (value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      act(() => {
        setter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    setValue('beta');
    expect(rows()).toEqual(['v2']);
    setValue('zzz');
    expect(rows()).toEqual([]);
    expect(host.textContent).toContain('No songs matching');

    setValue('mango');
    act(() => host.querySelector<HTMLButtonElement>('[data-row="v2"]')!.click());
    expect(mockPlayList).toHaveBeenCalledTimes(1);
    const [played, index] = mockPlayList.mock.calls[0]!;
    expect((played as Track[]).map((t) => t.videoId)).toEqual(['v1', 'v2', 'v3']);
    expect(index).toBe(1);
  });

  it('shows the playlist’s own Share link in its menu', () => {
    render();
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="More options for Road Trip"]')!.click());
    const items = [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(items.some((i) => i.textContent?.trim() === 'Share')).toBe(true);
  });
});
