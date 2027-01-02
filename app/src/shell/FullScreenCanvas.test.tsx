// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlayer } from '@/state/player';
import { FullScreenCanvas } from './FullScreenCanvas';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  usePlayer.setState({ status: 'playing' });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const video = () => host.querySelector<HTMLVideoElement>('video')!;
const wrap = () => host.querySelector<HTMLDivElement>('[data-ready], div[aria-hidden="true"]')!;
const render = (url: string) => act(() => root.render(<FullScreenCanvas url={url} />));

describe('FullScreenCanvas', () => {
  it('shows a muted looping clip under a scrim, hidden until it can play', () => {
    render('https://canvas.example/track.mp4');
    const el = video();
    expect(el.getAttribute('src')).toBe('https://canvas.example/track.mp4');
    expect(el.muted).toBe(true);
    expect(el.loop).toBe(true);
    expect(el.hasAttribute('playsinline')).toBe(true);
    expect(wrap().getAttribute('aria-hidden')).toBe('true');
    expect(wrap().hasAttribute('data-ready')).toBe(false);
    expect(wrap().className).toContain('opacity-0');
  });

  it('fades in on canplay and plays while the music plays', async () => {
    const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    render('https://canvas.example/track.mp4');
    act(() => void video().dispatchEvent(new Event('canplay')));
    expect(wrap().hasAttribute('data-ready')).toBe(true);
    expect(play).toHaveBeenCalled();
  });

  it('pauses with the music and stays hidden if the clip fails', async () => {
    vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pause = vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    render('https://canvas.example/track.mp4');
    act(() => void video().dispatchEvent(new Event('canplay')));
    act(() => usePlayer.setState({ status: 'paused' }));
    expect(pause).toHaveBeenCalled();
    act(() => void video().dispatchEvent(new Event('error')));
    expect(wrap().hasAttribute('data-ready')).toBe(false);
  });

  it('hides again when the track (and its clip) changes', () => {
    render('https://canvas.example/one.mp4');
    act(() => void video().dispatchEvent(new Event('canplay')));
    expect(wrap().hasAttribute('data-ready')).toBe(true);
    render('https://canvas.example/two.mp4');
    expect(video().getAttribute('src')).toBe('https://canvas.example/two.mp4');
    expect(wrap().hasAttribute('data-ready')).toBe(false);
  });
});
