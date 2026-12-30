// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db', () => ({ getAnalysis: async () => undefined, putAnalysis: async () => {} }));

import { useKaraoke } from '@/playback/karaoke/store';
import { analyzer } from './analyzer';

afterEach(() => useKaraoke.setState({ on: false }));

const tags = () => ({ title: 'T', artist: 'A' });

describe('Automix analysis and Karaoke', () => {
  it('never measures a track picked from an addon, and says so', () => {
    analyzer.request('src:addon-track', tags(), true);
    expect(analyzer.statusOf('src:addon-track')).toBe('skipped');
  });

  it('holds the queue while Karaoke is on, and lets it run again when it goes off', async () => {
    useKaraoke.setState({ on: true });
    analyzer.request('vid-hold-1', tags(), true);
    expect(analyzer.statusOf('vid-hold-1')).toBe('pending');
    useKaraoke.setState({ on: false });
    // The held queue starts running again: the track has left 'pending'.
    await vi.waitFor(() => expect(analyzer.statusOf('vid-hold-1')).not.toBe('pending'));
  });
});
