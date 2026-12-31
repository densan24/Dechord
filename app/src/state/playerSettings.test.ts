// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

describe('audio-only playback settings', () => {
  it('defaults Prefer Music Only on for fresh installs', async () => {
    const { usePlayer } = await import('./player');
    expect(usePlayer.getState().preferMusicOnly).toBe(true);
  });

  it('migrates existing installs from the old off default once, then keeps later explicit choices', async () => {
    localStorage.setItem('dechord:player', JSON.stringify({ preferMusicOnly: false }));
    const first = await import('./player');
    expect(first.usePlayer.getState().preferMusicOnly).toBe(true);
    first.usePlayer.getState().setPreferMusicOnly(false);
    expect(JSON.parse(localStorage.getItem('dechord:player')!) as { preferMusicOnly: boolean }).toMatchObject({
      preferMusicOnly: false,
    });

    vi.resetModules();
    const second = await import('./player');
    expect(second.usePlayer.getState().preferMusicOnly).toBe(false);
  });
});
