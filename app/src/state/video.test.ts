// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { claimVideoSurface, setVideoOn, useVideo } from './video';

afterEach(() => {
  localStorage.removeItem('dechord:video-on');
  useVideo.setState({ surfaces: 0, fullSurfaces: 0, videoId: null, heights: [], activeHeight: null, videoOn: false });
});

describe('audio-only default', () => {
  it('starts with the video picture off and remembers an explicit opt-in', () => {
    expect(useVideo.getState().videoOn).toBe(false);
    act(() => setVideoOn(true));
    expect(useVideo.getState().videoOn).toBe(true);
    expect(localStorage.getItem('dechord:video-on')).toBe('1');
    act(() => setVideoOn(false));
    expect(useVideo.getState().videoOn).toBe(false);
    expect(localStorage.getItem('dechord:video-on')).toBe('0');
  });
});

describe('video surface modes', () => {
  it('tracks mini vs full surfaces separately so miniplayer stays capped until full screen claims', () => {
    const miniHost = document.createElement('div');
    const fullHost = document.createElement('div');

    const releaseMini = claimVideoSurface(miniHost, 'cover', 'mini');
    expect(useVideo.getState().surfaces).toBe(1);
    expect(useVideo.getState().fullSurfaces).toBe(0);

    const releaseFull = claimVideoSurface(fullHost, 'contain', 'full');
    expect(useVideo.getState().surfaces).toBe(2);
    expect(useVideo.getState().fullSurfaces).toBe(1);
    expect(fullHost.querySelector('video')).not.toBeNull();

    releaseFull();
    expect(useVideo.getState().surfaces).toBe(1);
    expect(useVideo.getState().fullSurfaces).toBe(0);
    expect(miniHost.querySelector('video')).not.toBeNull();

    releaseMini();
    expect(useVideo.getState().surfaces).toBe(0);
    expect(useVideo.getState().fullSurfaces).toBe(0);
    expect(miniHost.querySelector('video')).toBeNull();
  });
});
