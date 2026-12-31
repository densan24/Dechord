// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { setVideoOn, useVideo } from '@/state/video';
import { VideoQuality } from './VideoQuality';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  localStorage.removeItem('dechord:video-on');
  localStorage.removeItem('dechord:video-quality');
  useVideo.setState({ surfaces: 0, fullSurfaces: 0, videoId: null, heights: [], activeHeight: null, videoOn: false, quality: 'auto' });
});

function menuItem(label: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"], [role="menuitem"]')).find(
    (item) => item.textContent?.includes(label),
  );
}

describe('VideoQuality', () => {
  it('offers audio-only by default and lets a resolution opt into the video picture', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    act(() => root.render(<VideoQuality />));

    const trigger = host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!;
    expect(trigger).not.toBeNull();
    expect(trigger.textContent).toContain('Audio');

    act(() => trigger.click());
    const audioOnly = menuItem('Audio only')!;
    expect(audioOnly.getAttribute('aria-checked')).toBe('true');

    const hd = menuItem('HD')!;
    expect(hd).toBeDefined();
    act(() => hd.click());
    expect(useVideo.getState().videoOn).toBe(true);
    expect(useVideo.getState().quality).toBe(720);

    act(() => root.unmount());
    host.remove();
  });
});
