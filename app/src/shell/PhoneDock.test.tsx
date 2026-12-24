// @vitest-environment happy-dom
import { act } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlaylist } from '@/data/music/local';
import LibraryHomePage from '@/pages/LibraryHomePage';
import { pages } from '@/pageRegistry';
import { usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import { MobileTopBar } from './MobileTopBar';
import { PHONE_TABS, phoneTabOf } from './navItems';
import { recordLocation, resetNavigationMemory } from './navigationMemory';
import { PhoneDock } from './PhoneDock';
import { Sidebar } from './Sidebar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const spotify = vi.hoisted(() => ({ signedIn: false }));
vi.mock('@/extension/useSpotifyAuth', async (original) => ({
  ...(await original<object>()),
  useSpotifySignedIn: () => spotify.signedIn,
}));

let host: HTMLDivElement;
let root: Root;
let href = '';

function Where() {
  const location = useLocation();
  href = `${location.pathname}${location.search}`;
  recordLocation(location);
  return null;
}

function Shell() {
  return (
    <>
      <Where />
      <MobileTopBar />
      <main id="scrollable-page" />
      <PhoneDock />
    </>
  );
}

const show = (what: React.ReactNode, at = '/home') =>
  act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[at]}>{what}</MemoryRouter>
      </QueryClientProvider>,
    ),
  );

const find = (selector: string) => host.querySelector<HTMLElement>(selector)!;
const tab = (id: string) => find(`[data-tab="${id}"]`);
const dock = () => find('[data-phone-dock]');
const folded = () => dock().hasAttribute('data-folded');
const click = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })));
/** The names of the tabs that can be reached at the moment. */
const live = () => [...host.querySelectorAll<HTMLElement>('[data-tab]')].filter((el) => !el.inert).map((el) => el.dataset.tab);

const page = () => find('#scrollable-page');
const touch = () => act(() => void page().dispatchEvent(new Event('touchstart')));
/** The page scrolled to [top] in steps of 10px, as a finger moves it. */
function scrollTo(top: number) {
  act(() => {
    while (page().scrollTop !== top) {
      page().scrollTop += Math.max(-10, Math.min(10, top - page().scrollTop));
      page().dispatchEvent(new Event('scroll'));
    }
  });
}

const togglePlay = vi.fn();

beforeEach(() => {
  resetNavigationMemory();
  spotify.signedIn = false;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  usePlayer.setState({
    status: 'playing',
    togglePlay,
    nowPlaying: {
      videoId: 'vid-0',
      title: 'Track 0',
      artist: 'Artist',
      artworkUrl: null,
      durationSec: 180,
      streamInfo: null,
      stream: null,
      format: null,
      loudnessDb: null,
    },
  });
  useUi.setState({ fullScreen: false, fullScreenPhase: 'closed' });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  vi.clearAllMocks();
});

describe('the phone’s destinations', () => {
  it('keeps Settings in the top bar, outside the dock, on every page', async () => {
    for (const at of ['/home', '/new', '/library', '/library/songs', '/search', '/downloads', '/album/x']) {
      await show(<Shell />, at);
      const gear = find('header a[href="/settings"]');
      expect(gear.getAttribute('aria-label')).toBe('Settings');
      expect(dock().contains(gear)).toBe(false);
      act(() => root.unmount());
      root = createRoot(host);
    }
  });

  it('opens Settings from the gear, and the gear goes back', async () => {
    await show(<Shell />, '/library/songs');
    await click(find('header a[href="/settings"]'));
    expect(href).toBe('/settings');
    expect(tab('library').getAttribute('aria-current')).toBe('page');
    await click(find('header a[aria-label="Close Settings"]'));
    expect(href).toBe('/library/songs');
  });

  it('leads to every page the desktop’s sidebar does', async () => {
    spotify.signedIn = true;
    createPlaylist('Road trip');
    const hrefs = () => [...host.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href')!);
    const playlistListed = () => vi.waitFor(() => act(async () => expect(hrefs().join()).toContain('/playlist/')));
    await show(<Sidebar />);
    await playlistListed();
    const wanted = new Set(hrefs());
    expect(wanted.size).toBeGreaterThan(12);
    act(() => root.unmount());
    root = createRoot(host);
    await show(
      <>
        <Shell />
        <LibraryHomePage />
      </>,
    );
    await playlistListed();
    const phone = new Set(hrefs());
    expect([...wanted].filter((to) => !phone.has(to))).toEqual([]);
  });

  it('has a page behind every tab', () => {
    expect(PHONE_TABS.map((t) => t.to).filter((to) => !pages.some((p) => p.path === to))).toEqual([]);
    expect(phoneTabOf('/downloads')).toBe('library');
    expect(phoneTabOf('/spotify/playlist/x')).toBe('library');
    expect(phoneTabOf('/album/x')).toBeNull();
  });

  it('opens each tab and marks it, and keeps the tab on a page opened from it', async () => {
    await show(<Shell />);
    for (const id of ['new', 'library', 'search', 'home']) {
      await click(tab(id));
      expect(href).toBe(`/${id}`);
      expect(host.querySelectorAll('[data-tab][aria-current="page"]')).toHaveLength(1);
      expect(tab(id).getAttribute('aria-current')).toBe('page');
    }
  });
});

describe('folding', () => {
  it('folds on the way down and unfolds on the way up', async () => {
    await show(<Shell />, '/library/songs');
    expect(live()).toEqual(['home', 'new', 'library', 'search']);
    expect(find('[data-search-circle]').inert).toBe(true);
    touch();
    scrollTo(200);
    expect(folded()).toBe(true);
    // One row: the tab you are in, the player, Search.
    expect(live()).toEqual(['library']);
    expect(find('[data-search-circle]').inert).toBe(false);
    scrollTo(190);
    expect(folded()).toBe(true);
    scrollTo(160);
    expect(folded()).toBe(false);
  });

  it('unfolds at the top of the page', async () => {
    await show(<Shell />);
    touch();
    scrollTo(80);
    expect(folded()).toBe(true);
    scrollTo(0);
    expect(folded()).toBe(false);
  });

  it('ignores a page putting its own scroll position back', async () => {
    await show(<Shell />);
    scrollTo(600);
    expect(folded()).toBe(false);
  });

  it('unfolds on a tap on the tab, without leaving the page', async () => {
    await show(<Shell />, '/library/songs');
    touch();
    scrollTo(200);
    await click(tab('library'));
    expect(folded()).toBe(false);
    expect(href).toBe('/library/songs');
    await click(tab('library'));
    expect(href).toBe('/library');
  });

  it('unfolds on the next page, and Search is one tap away', async () => {
    await show(<Shell />, '/library/songs');
    touch();
    scrollTo(200);
    await click(find('[data-search-circle]'));
    expect(href).toBe('/search');
    expect(folded()).toBe(false);
  });

  it('keeps the last tab as the circle while Search is open', async () => {
    await show(<Shell />, '/library');
    await click(tab('search'));
    touch();
    scrollTo(200);
    expect(live()).toEqual(['library']);
  });
});

describe('the player in the dock', () => {
  const button = (name: string) => find(`[data-mini-player] button[aria-label="${name}"]`);

  it('has all its controls unfolded, and play/pause and the way to the full player folded', async () => {
    await show(<Shell />);
    expect(['Previous', 'Pause', 'Next'].map((name) => button(name).inert)).toEqual([false, false, false]);
    touch();
    scrollTo(200);
    expect(['Previous', 'Pause', 'Next'].map((name) => button(name).inert)).toEqual([true, false, true]);
    await click(button('Pause'));
    expect(togglePlay).toHaveBeenCalledTimes(1);
    await click(find('[data-mini-player] button'));
    expect(useUi.getState().fullScreen).toBe(true);
  });

  it('leaves the tabs working when nothing is playing', async () => {
    usePlayer.setState({ nowPlaying: null });
    await show(<Shell />);
    expect(host.querySelector('[data-mini-player]')).toBeNull();
    await click(tab('library'));
    expect(href).toBe('/library');
  });

  it('is out of reach under the full player', async () => {
    await show(<Shell />);
    act(() => useUi.setState({ fullScreenPhase: 'open' }));
    expect(dock().inert).toBe(true);
  });
});
