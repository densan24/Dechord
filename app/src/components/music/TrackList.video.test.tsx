// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@/data/music/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/state/player', () => {
  const state = {
    nowPlaying: null,
    queue: [],
    index: -1,
    status: 'idle',
    playTracks: () => {},
    togglePlay: () => {},
  };
  const usePlayer = Object.assign((selector: (s: typeof state) => unknown) => selector(state), {
    getState: () => state,
  });
  return { usePlayer, shuffled: (tracks: Track[]) => tracks, playTrack: () => {} };
});

vi.mock('./play', () => ({
  playList: vi.fn(),
  playTrack: vi.fn(),
  prepareTrack: (t: Track) => t,
}));

vi.mock('./TrackMenu', () => ({ TrackMenu: () => null }));

import { TrackList } from './TrackList';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const track = (videoId: string, video?: boolean): Track => ({
  videoId,
  title: videoId,
  artists: [{ name: 'An artist', id: null }],
  album: null,
  durationSec: 200,
  explicit: false,
  thumbnail: `https://img/${videoId}.jpg`,
  index: null,
  plays: null,
  video,
});

function render(tracks: Track[], variant: 'album' | 'playlist') {
  act(() => {
    root.render(<TrackList tracks={tracks} variant={variant} />);
  });
}

const artBox = (title: string) => {
  const row = [...host.querySelectorAll<HTMLElement>('[data-variant] .group\\/row')].find((el) =>
    el.querySelector('span.truncate')?.textContent === title,
  );
  expect(row, `row for ${title}`).toBeTruthy();
  return row!.querySelector<HTMLElement>('div.relative.grid.shrink-0');
};

describe('a playlist row that YouTube says is a music video', () => {
  it('draws a 16:9 artwork box, wider than a song row', () => {
    render([track('song0000001', false), track('video000001', true)], 'playlist');
    const song = artBox('song0000001')!;
    const video = artBox('video000001')!;
    expect(song.className).toContain('w-10');
    expect(song.className).not.toContain('w-[71px]');
    expect(video.className).toContain('w-[71px]');
    expect(song.querySelector('img')).toBeTruthy();
    expect(video.querySelector('img')).toBeTruthy();
  });

  it('only widens playlist rows, never the album list’s number cell', () => {
    render([track('video000001', true)], 'album');
    const cell = host.querySelector<HTMLElement>('div.relative.grid.shrink-0')!;
    expect(cell.className).toContain('w-10');
    expect(cell.className).not.toContain('w-[71px]');
  });
});
