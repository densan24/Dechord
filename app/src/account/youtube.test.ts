// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { fetchPlaylist } from '@/data/music/api';
import { accountPlaylistPage } from './google';
import { installPhone, removePhone } from './testPhone';
import { fetchAccountPlaylists, fetchSubscriptions, secondsOf } from './youtube';

afterEach(() => {
  removePhone();
  vi.unstubAllGlobals();
});

const thumbnails = { default: { url: 'small', width: 120 }, maxres: { url: 'large', width: 1280 }, high: { url: 'middle', width: 480 } };
const row = (videoId: string, title: string, owner?: string) => ({
  snippet: { title, thumbnails, channelTitle: 'Ada', resourceId: { videoId }, ...(owner && { videoOwnerChannelTitle: owner, videoOwnerChannelId: 'UCo' }) },
});

/** An account with 51 playlists, some likes and two pages of one private playlist. */
function youtube(url: URL): object {
  const { pathname, searchParams: q } = url;
  const page = q.get('pageToken');
  switch (pathname) {
    case '/youtube/v3/channels':
      return { items: [{ id: 'UCada', contentDetails: { relatedPlaylists: { likes: 'LL' } } }] };
    case '/youtube/v3/playlists':
      if (q.get('id') === 'LL') return { items: [] };
      if (q.get('id')) return { items: [{ id: q.get('id'), snippet: { title: 'Nyimbo zanga', description: 'Private', thumbnails } }] };
      return page
        ? { items: [{ id: 'PL51', snippet: { title: 'Last' }, contentDetails: { itemCount: 1 } }] }
        : { items: [{ id: 'PL1', snippet: { title: 'Nyimbo zanga', thumbnails }, contentDetails: { itemCount: 1200 } }], nextPageToken: 'two' };
    case '/youtube/v3/playlistItems':
      return page
        ? { items: [row('ccccccccccc', 'Third', 'Someone')], pageInfo: { totalResults: 4 } }
        : {
            items: [row('aaaaaaaaaaa', 'Zakwathu', 'Lucius Banda - Topic'), row('xxxxxxxxxxx', 'Private video'), row('bbbbbbbbbbb', 'Live', 'Radio')],
            nextPageToken: 'two',
            pageInfo: { totalResults: 4 },
          };
    case '/youtube/v3/videos':
      return { items: [{ id: 'aaaaaaaaaaa', contentDetails: { duration: 'PT4M5S' } }, { id: 'bbbbbbbbbbb', contentDetails: { duration: 'P0D' } }] };
    case '/youtube/v3/subscriptions':
      return { items: [{ snippet: { title: 'Black Missionaries', thumbnails, resourceId: { channelId: 'UCbm' } } }, { snippet: { title: 'Gone' } }] };
  }
  throw new Error(`unexpected ${pathname}`);
}

it('lists Liked Videos and then every playlist, page by page', async () => {
  installPhone({}, youtube);
  const first = await fetchAccountPlaylists();
  expect(first.data.map(({ id, title, subtitle, thumbnail }) => [id, title, subtitle, thumbnail])).toEqual([
    ['dechord:account:LL', 'Liked Videos', 'From YouTube', null],
    ['dechord:account:PL1', 'Nyimbo zanga', '1,200 videos', 'large'],
  ]);
  const second = await first.next!();
  expect(second.data.map((item) => [item.title, item.subtitle])).toEqual([['Last', '1 video']]);
  expect(second.next).toBeNull();
});

it('opens a private playlist as the account, without asking YouTube anonymously', async () => {
  const anonymous = vi.fn();
  vi.stubGlobal('fetch', anonymous);
  installPhone({}, youtube);
  for (const id of [accountPlaylistPage('PL1'), `VL${accountPlaylistPage('PL1')}`]) {
    const { page, more } = await fetchPlaylist(id);
    expect(page).toMatchObject({ id: 'dechord:account:PL1', title: 'Nyimbo zanga', meta: '4 videos', library: null });
    // The private video can't be played, so it isn't a row; a live stream has no length.
    expect(page.tracks.map((t) => [t.videoId, t.artists[0]!.name, t.durationSec])).toEqual([
      ['aaaaaaaaaaa', 'Lucius Banda', 245],
      ['bbbbbbbbbbb', 'Radio', null],
    ]);
    const next = await more!();
    expect(next.data.map((t) => t.title)).toEqual(['Third']);
    expect(next.next).toBeNull();
  }
  expect(anonymous).not.toHaveBeenCalled();
});

it('names the likes, which YouTube does not', async () => {
  installPhone({}, youtube);
  expect((await fetchPlaylist(accountPlaylistPage('LL'))).page).toMatchObject({ title: 'Liked Videos', thumbnail: 'large' });
});

it('shows a playlist whose lengths could not be read', async () => {
  installPhone({}, (url) => (url.pathname.endsWith('/videos') ? { status: 500, body: {} } : youtube(url)));
  expect((await fetchPlaylist(accountPlaylistPage('PL1'))).page.tracks.map((t) => t.durationSec)).toEqual([null, null]);
});

it('lists subscriptions as artists', async () => {
  installPhone({}, youtube);
  expect((await fetchSubscriptions()).data).toMatchObject([{ kind: 'artist', id: 'UCbm', title: 'Black Missionaries', thumbnail: 'large' }]);
});

it('says an account without a channel has nothing to show', async () => {
  installPhone({}, () => ({ pageInfo: { totalResults: 0 } }));
  await expect(fetchAccountPlaylists()).rejects.toThrow('no YouTube channel');
});

it('reads the lengths YouTube writes', () => {
  expect(['PT4M5S', 'PT1H2M3S', 'P1DT1S', 'PT30S', 'PT2H', 'P0D', '', undefined].map(secondsOf)).toEqual([245, 3723, 86401, 30, 7200, null, null, null]);
});

it('asks about a playlist and reads its rows one at a time, never together', async () => {
  const events: string[] = [];
  installPhone({
    get: async (options) => {
      const url = new URL(options.url!);
      const resource = url.pathname.split('/').pop()!;
      events.push(`start:${resource}`);
      // The playlist ask is slow; the rows must still wait for it to answer.
      await new Promise((resolve) => setTimeout(resolve, resource === 'playlists' ? 20 : 1));
      events.push(`end:${resource}`);
      return { status: 200, body: JSON.stringify(youtube(url)) };
    },
  });
  const { page } = await fetchPlaylist(accountPlaylistPage('PL1'));
  expect(page.tracks.map((t) => t.videoId)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  expect(events.indexOf('start:playlistItems')).toBeGreaterThan(events.indexOf('end:playlists'));
  expect(events.indexOf('start:videos')).toBeGreaterThan(events.indexOf('end:playlistItems'));
});

it('gives up on an ask the phone never answers instead of loading forever', async () => {
  vi.useFakeTimers();
  try {
    installPhone({ get: () => new Promise<object>(() => {}) });
    const ask = fetchAccountPlaylists();
    const settled = expect(ask).rejects.toMatchObject({ problem: 'OFFLINE' });
    await vi.advanceTimersByTimeAsync(30_000);
    await settled;
  } finally {
    vi.useRealTimers();
  }
});
