// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/extension/useExtension', () => ({
  extensionQueryKey: ['extension', 'detect'],
  useExtension: () => ({ state: 'missing' }),
}));

vi.mock('@/components/PageHeader', () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

vi.mock('@/components/music/Lockups', () => ({
  CircleLockup: () => null,
  SquareLockup: ({ item }: { item: { title: string } }) => <span>{item.title}</span>,
  VideoLockup: () => null,
}));

vi.mock('@/components/music/States', () => ({
  EmptyState: ({ title }: { title: string }) => <p data-testid="empty-state">{title}</p>,
  LoadError: () => <p>Load error</p>,
  LoadMoreError: () => <p>Load more error</p>,
  NeedsExtension: () => <p data-testid="needs-extension">Needs extension</p>,
}));

vi.mock('@/components/music/TrackList', () => ({
  TrackList: ({ tracks }: { tracks: { videoId: string; title: string }[] }) => (
    <div data-testid="track-list">
      {tracks.map((track) => (
        <span key={track.videoId}>{track.title}</span>
      ))}
    </div>
  ),
}));

vi.mock('@/skeletons/PageSkeletons', () => ({ PlainSkeleton: () => <p>Loading</p> }));

import { libraryQuery } from '@/data/music/queries';
import type { Track } from '@/data/music/types';
import LibraryPage from './LibraryPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const savedTrack: Track = {
  videoId: 'local-song',
  title: 'Saved while offline',
  artists: [{ name: 'Local Artist', id: 'UC_LOCAL' }],
  album: null,
  durationSec: 180,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
};

let host: HTMLDivElement;
let root: Root;
let queryClient: QueryClient;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(
    'dechord:library',
    JSON.stringify({
      likes: [savedTrack],
      history: [],
      playlists: [
        { id: 'offline-playlist', title: 'Saved offline playlist', tracks: [savedTrack], createdAt: 1 },
      ],
      saved: [],
      disliked: [],
    }),
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  act(() => root.unmount());
  queryClient.clear();
  host.remove();
});

async function renderLibrary(section: 'songs' | 'playlists') {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/library/${section}`]}>
          <Routes>
            <Route path="/library/:section" element={<LibraryPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await queryClient.fetchInfiniteQuery(libraryQuery(section));
  });
}

describe('LibraryPage without the browser extension', () => {
  it('renders locally stored liked songs while extension detection is missing', async () => {
    await renderLibrary('songs');

    expect(host.textContent).toContain('Saved while offline');
    expect(host.querySelector('[data-testid="needs-extension"]')).toBeNull();
  });

  it('renders locally stored playlists while extension detection is missing', async () => {
    await renderLibrary('playlists');

    expect(host.textContent).toContain('Saved offline playlist');
    expect(host.querySelector('[data-testid="needs-extension"]')).toBeNull();
  });
});
