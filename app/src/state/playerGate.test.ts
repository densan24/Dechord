// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import type { DetectedExtension } from '@dechord/shared/bridge';
import type { Track } from '@/data/music/types';
import { config } from '@/config';
import { extensionQueryKey } from '@/extension/useExtension';
import { queryClient } from '@/lib/queryClient';
import { usePlayer } from './player';

/**
 * Regression: `startAt` demanded the browser extension even on platforms that
 * are their own bridge (config.desktop / config.native), so every tap on the
 * Android APK and the desktop exe failed in milliseconds with "YouTube
 * playback needs the Dechord extension." — the song never even started to
 * load. The gate must refuse only a plain browser with no capable extension.
 */

const EXTENSION_MESSAGE = 'YouTube playback needs the Dechord extension.';

const song: Track = {
  videoId: 'video123456',
  title: 'Test Song',
  artists: [{ name: 'Test Artist', id: null }],
  album: null,
  durationSec: 200,
  explicit: false,
  thumbnail: null,
  index: null,
  plays: null,
};

const source = { title: 'Test', type: 'search' as const, id: null };

/** `config.desktop` is a plain boolean captured at module load; flip the runtime copy. */
const mutableConfig = config as unknown as { desktop: boolean };

function setExtension(capabilities: string[] | null): void {
  if (capabilities === null) {
    queryClient.removeQueries({ queryKey: extensionQueryKey });
    return;
  }
  queryClient.setQueryData(
    extensionQueryKey,
    { info: { capabilities } } as unknown as DetectedExtension,
  );
}

function tap(): void {
  usePlayer.getState().playTrack(song, source);
}

beforeEach(() => {
  mutableConfig.desktop = false;
  Reflect.deleteProperty(window, 'dechordNative');
  setExtension(null);
  usePlayer.setState({ status: 'idle', error: null });
});

describe('the extension gate on a tap', () => {
  it('refuses a plain browser with no extension, with the extension message', () => {
    tap();
    const state = usePlayer.getState();
    expect(state.status).toBe('error');
    expect(state.error).toBe(EXTENSION_MESSAGE);
  });

  it('refuses a browser whose extension has no YouTube capability', () => {
    setExtension(['tabs']);
    tap();
    const state = usePlayer.getState();
    expect(state.status).toBe('error');
    expect(state.error).toBe(EXTENSION_MESSAGE);
  });

  it('lets a browser with a capable extension through to loading', () => {
    setExtension(['yt']);
    tap();
    const state = usePlayer.getState();
    expect(state.status).toBe('loading');
    expect(state.error).toBeNull();
  });

  it('lets the desktop app through without any extension', () => {
    mutableConfig.desktop = true;
    tap();
    const state = usePlayer.getState();
    expect(state.status).toBe('loading');
    expect(state.error).toBeNull();
  });

  it('lets the Android shell through without any extension', () => {
    Object.assign(window, { dechordNative: true });
    tap();
    const state = usePlayer.getState();
    expect(state.status).toBe('loading');
    expect(state.error).toBeNull();
  });
});
