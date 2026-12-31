// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { setVideoOn, useVideo } from '@/state/video';
import { VideoSurface } from './VideoSurface';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  localStorage.removeItem('dechord:video-on');
  useVideo.setState({ surfaces: 0, fullSurfaces: 0, videoId: null, heights: [], activeHeight: null, videoOn: false });
});

describe('VideoSurface', () => {
  it('claims no picture surface while audio-only is the default, and claims one once video is opted into', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(<VideoSurface />));
    expect(useVideo.getState().surfaces).toBe(0);
    expect(host.querySelector('video')).toBeNull();

    act(() => setVideoOn(true));
    expect(useVideo.getState().surfaces).toBe(1);
    expect(host.querySelector('video')).not.toBeNull();

    act(() => setVideoOn(false));
    expect(useVideo.getState().surfaces).toBe(0);
    expect(host.querySelector('video')).toBeNull();

    act(() => root.unmount());
    host.remove();
  });
});
