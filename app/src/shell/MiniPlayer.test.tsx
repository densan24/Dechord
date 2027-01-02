// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueueEntry } from '@/playback/queue/timeline';
import { usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import { MiniPlayer } from './MiniPlayer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const entry = (n: number): QueueEntry => ({
  entryId: `entry-${n}`,
  tier: 'context',
  source: { title: 'Test', type: 'playlist', id: 'pl' },
  track: {
    videoId: `vid-${n}`,
    title: `Track ${n}`,
    artists: [{ name: 'Artist', id: null }],
    album: null,
    thumbnail: null,
    durationSec: 180,
    explicit: false,
    index: null,
    plays: null,
  },
});

const next = vi.fn();
const previous = vi.fn();
const togglePlay = vi.fn();
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  usePlayer.setState({
    queue: [entry(0), entry(1)],
    index: 0,
    status: 'playing',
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
    next,
    previous,
    togglePlay,
  });
  useUi.setState({ fullScreen: false, fullScreenPhase: 'closed' });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

const render = () => act(() => root.render(<MiniPlayer />));
const button = (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true })));

/** A finger down on [el], moving by (dx, dy), then lifting. */
function swipe(el: Element, dx: number, dy: number) {
  const at = (type: string, x: number, y: number) =>
    new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y });
  act(() => void el.dispatchEvent(at('pointerdown', 200, 800)));
  act(() => void window.dispatchEvent(at('pointermove', 200 + dx / 2, 800 + dy / 2)));
  act(() => void window.dispatchEvent(at('pointermove', 200 + dx, 800 + dy)));
  act(() => void window.dispatchEvent(at('pointerup', 200 + dx, 800 + dy)));
}

describe('MiniPlayer', () => {
  it('shows nothing until a song is loaded', () => {
    usePlayer.setState({ nowPlaying: null });
    render();
    expect(host.textContent).toBe('');
  });

  it('names the song and drives the one player with previous, play/pause and next', () => {
    render();
    expect(host.textContent).toContain('Track 0');
    expect(host.textContent).toContain('Artist');
    click(button('Previous'));
    click(button('Pause'));
    click(button('Next'));
    expect([previous, togglePlay, next].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    expect(useUi.getState().fullScreen).toBe(false);
  });

  it('opens the full player on a tap', () => {
    render();
    click(button('Open player: Track 0 by Artist'));
    expect(useUi.getState().fullScreen).toBe(true);
  });

  it('skips on a sideways swipe without also opening the player', () => {
    render();
    const info = button('Open player: Track 0 by Artist');
    swipe(info, -120, 4);
    click(info); // the click that follows a swipe
    expect(next).toHaveBeenCalledTimes(1);
    expect(useUi.getState().fullScreen).toBe(false);
    swipe(info, 120, -6);
    expect(previous).toHaveBeenCalledTimes(1);
  });

  it('gives a music-video still the wide thumb even with no picture loaded', () => {
    // Audio-only default: the picture is not streamed, but the track's still
    // is 16:9 — a square thumb would crop it zoomed-in from both sides.
    const nowPlaying = usePlayer.getState().nowPlaying!;
    usePlayer.setState({ nowPlaying: { ...nowPlaying, artworkUrl: 'https://i.ytimg.com/vi/vid-0/hqdefault.jpg' } });
    render();
    const thumb = host.querySelector('[data-mini-art]');
    expect(thumb?.className).toContain('w-16');
    expect(thumb?.className).not.toContain('size-10');
  });

  it('keeps the square thumb for cover artwork', () => {
    const nowPlaying = usePlayer.getState().nowPlaying!;
    usePlayer.setState({
      nowPlaying: { ...nowPlaying, artworkUrl: 'https://lh3.googleusercontent.com/example=w544-h544-l90-rj' },
    });
    render();
    const thumb = host.querySelector('[data-mini-art]');
    expect(thumb?.className).toContain('size-10');
    expect(thumb?.className).not.toContain('w-16');
  });

  it('opens on a swipe up and ignores short drags', () => {
    render();
    const info = button('Open player: Track 0 by Artist');
    swipe(info, -15, 0);
    expect(next).not.toHaveBeenCalled();
    swipe(info, 0, -120);
    expect(useUi.getState().fullScreen).toBe(true);
  });
});

