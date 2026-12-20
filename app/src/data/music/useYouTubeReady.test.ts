// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

// The hook's only collaborator is the extension probe; on Android there is no
// extension and there never will be, so the probe answers "missing" either way.
vi.mock('@/extension/useExtension', () => ({
  extensionQueryKey: ['extension'],
  useExtension: () => ({ state: 'missing' as const }),
}));

import { useYouTubeReady } from './queries';

/**
 * Regression: with `config.native` captured as false at import (PR #10's bug),
 * the Android app answered ready:false/missing:true — every YouTube query
 * stayed disabled and the UI blamed the extension. The flag must be read at
 * render time so the shell reports ready without one.
 */
describe('useYouTubeReady', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'dechordNative');
  });

  it('reports ready in the Android shell with no extension present', () => {
    Reflect.deleteProperty(window, 'dechordNative');
    // Browser first: the extension is missing, so playback waits for it.
    expect(useYouTubeReady()).toEqual({ ready: false, missing: true });

    // The shell installs after module load; the next render must see it.
    Object.assign(window, { dechordNative: true });
    expect(useYouTubeReady()).toEqual({ ready: true, missing: false });
  });

  it('still waits for the extension in a plain browser', () => {
    Reflect.deleteProperty(window, 'dechordNative');
    expect(useYouTubeReady()).toEqual({ ready: false, missing: true });
  });
});
