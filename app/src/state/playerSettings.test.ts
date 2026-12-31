// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

describe('audio-only playback settings', () => {
  it('defaults to audio-only picture off without gating startup on the stubbed music-only lookup', async () => {
    const { usePlayer } = await import('./player');
    const { useVideo } = await import('./video');
    expect(useVideo.getState().videoOn).toBe(false);
    expect(usePlayer.getState().preferMusicOnly).toBe(false);
  });

  it('keeps an explicit music-only choice across visits', async () => {
    const first = await import('./player');
    first.usePlayer.getState().setPreferMusicOnly(true);
    expect(JSON.parse(localStorage.getItem('dechord:player')!) as { preferMusicOnly: boolean }).toMatchObject({
      preferMusicOnly: true,
    });

    vi.resetModules();
    const second = await import('./player');
    expect(second.usePlayer.getState().preferMusicOnly).toBe(true);
  });
});
