// @vitest-environment happy-dom
import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ScrobbleSettingsChange, ScrobbleSnapshot } from '@/desktop';

const calls = vi.hoisted(() => ({
  set: [] as ScrobbleSettingsChange[],
  connectLastfm: 0,
  disconnect: [] as string[],
}));

// A desktop build with Last.fm set up, Last.fm connected and nothing else.
let snapshot: ScrobbleSnapshot = {
  lastfm: { available: true, username: 'ada', connected: true, scrobble: true, nowPlaying: true, primaryArtistOnly: false, signingIn: false, error: null },
  listenbrainz: { connected: false, username: null, enabled: true, primaryArtistOnly: false },
  resonance: { connected: false, server: '', username: '', enabled: true, nowPlaying: true, primaryArtistOnly: false, thresholdPercent: 45 },
  rules: { minDurationSec: 30, delayPercent: 0.5, delaySeconds: 180 },
  pending: 0,
};

vi.mock('@/desktop', () => ({
  desktop: {
    openExternal: () => {},
    scrobbling: {
      snapshot: () => Promise.resolve(snapshot),
      set: (change: ScrobbleSettingsChange) => {
        calls.set.push(change);
        return Promise.resolve(snapshot);
      },
      connectLastfm: () => {
        calls.connectLastfm += 1;
        return Promise.resolve(snapshot);
      },
      cancelLastfm: () => Promise.resolve(snapshot),
      connectListenBrainz: () => Promise.resolve({ ok: true }),
      connectResonance: () => Promise.resolve({ ok: true }),
      disconnect: (service: string) => {
        calls.disconnect.push(service);
        return Promise.resolve(snapshot);
      },
      nowPlaying: () => {},
      listen: () => {},
      onChange: (callback: (value: ScrobbleSnapshot) => void) => {
        onChange = callback;
        return () => {};
      },
    },
  },
}));

let onChange: (value: ScrobbleSnapshot) => void = () => {};
const { useScrobbling } = await import('@/playback/scrobbling');
const { default: ScrobblingSettingsPage } = await import('./ScrobblingSettingsPage');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  calls.set.length = 0;
  calls.disconnect.length = 0;
  calls.connectLastfm = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function show(Page: ComponentType) {
  await act(async () => {
    // The page reads the store, which the mocked bridge fills in when the module loads.
    useScrobbling.setState({ snapshot });
    root.render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    );
  });
}

const text = () => document.body.textContent ?? '';
const button = (label: string) =>
  [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null;

it('shows each service, and the rules only while Last.fm is connected', async () => {
  await show(ScrobblingSettingsPage);
  expect(text()).toContain('Last.fm');
  expect(text()).toContain('ada');
  expect(text()).toContain('Now Playing');
  expect(text()).toContain('ListenBrainz');
  expect(text()).toContain('Resonance');
  expect(text()).toContain('When a Song Counts on Last.fm');
  expect(text()).toContain('Shortest Song');
  expect(text()).not.toContain('waiting to be sent');
});

it('sends a switch change and the rule choices from Settings', async () => {
  await show(ScrobblingSettingsPage);
  const switches = [...document.body.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  expect(switches.length).toBeGreaterThan(0);
  await act(async () => {
    switches[0]!.click();
  });
  expect(calls.set).toContainEqual({ lastfm: { scrobble: false } });

  // The first select on the page is the shortest scrobblable song.
  const select = document.body.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
  expect(select).not.toBeNull();
  await act(async () => {
    select!.click();
  });
  const option = [...document.querySelectorAll('[role="menu"] [role="menuitemradio"], [role="menu"] button')].find((item) =>
    item.textContent?.includes('Any length'),
  );
  expect(option, 'the Any length choice').toBeTruthy();
  await act(async () => {
    (option as HTMLElement).click();
  });
  expect(calls.set).toContainEqual({ rules: { minDurationSec: 0 } });
});

it('offers Disconnect for a connected account, and Connect for one nobody is signed in to', async () => {
  await show(ScrobblingSettingsPage);
  await act(async () => {
    button('Disconnect')!.click();
  });
  expect(calls.disconnect).toEqual(['lastfm']);

  snapshot = { ...snapshot, lastfm: { ...snapshot.lastfm, connected: false, username: null } };
  await show(ScrobblingSettingsPage);
  expect(text()).toContain('Not connected');
  await act(async () => {
    button('Connect')!.click();
  });
  expect(calls.connectLastfm).toBe(1);
});

it('says where to find a ListenBrainz token when no account is connected', async () => {
  await show(ScrobblingSettingsPage);
  expect(document.body.querySelector('input[aria-label="ListenBrainz user token"]')).not.toBeNull();
  expect(text()).toContain('listenbrainz.org/settings');
});
