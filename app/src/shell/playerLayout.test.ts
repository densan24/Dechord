import { describe, expect, it } from 'vitest';
import {
  LANDSCAPE_ART,
  LANDSCAPE_QUERY,
  WIDE_PLAYER_QUERY,
  artSize,
  playerColumnClass,
  playerControlsClass,
  playerGridClass,
  playerLayout,
} from './playerLayout';

describe('the full-screen player layout', () => {
  it('names the queries it picks its layout from', () => {
    // A short, wide window is a phone on its side; the tablet breakpoint is 600dp.
    expect(LANDSCAPE_QUERY).toContain('orientation: landscape');
    expect(LANDSCAPE_QUERY).toContain('max-height: 500px');
    expect(WIDE_PLAYER_QUERY).toContain('min-width: 600px');
  });

  it('splits portrait, landscape phone and tablet', () => {
    expect(playerLayout(false, false)).toEqual({ phoneLandscape: false, wide: false });
    expect(playerLayout(true, false)).toEqual({ phoneLandscape: true, wide: false });
    expect(playerLayout(true, true)).toEqual({ phoneLandscape: true, wide: true });
    expect(playerLayout(false, true)).toEqual({ phoneLandscape: false, wide: true });
  });

  it('gives a phone on its side a single column grid with the deck and controls side by side inside it', () => {
    const grid = playerGridClass({ theater: false, column: false, phoneLandscape: true });
    expect(grid).toContain('grid-cols-[minmax(0,1fr)]');
    expect(grid).toContain('py-4');
    expect(grid).not.toContain('max-md:grid-cols-[minmax(0,420px)]');
    // The art token is bounded by the short side, not by a desktop-height subtraction.
    expect(LANDSCAPE_ART).toContain('vh');
    expect(playerColumnClass({ theater: false, column: false, phoneLandscape: true })).toContain('flex-row');
  });

  it('keeps the single-column portrait layout and the side column when lyrics or the queue is open', () => {
    const portrait = playerGridClass({ theater: false, column: false, phoneLandscape: false });
    expect(portrait).toContain('max-md:grid-cols-[minmax(0,420px)]');
    const withColumn = playerGridClass({ theater: false, column: true, phoneLandscape: false });
    expect(withColumn).toContain('grid-cols-[var(--art)_minmax(0,38vw)]');
    expect(playerColumnClass({ theater: false, column: true, phoneLandscape: false })).toContain('max-md:order-2');
  });

  it('leaves the video theater bar layout alone', () => {
    expect(playerGridClass({ theater: true, column: false, phoneLandscape: false })).toContain('absolute inset-x-0 bottom-0');
    expect(playerColumnClass({ theater: true, column: false, phoneLandscape: true })).toContain('w-[min(720px,100%)]');
  });
});

describe('the landscape phone deck', () => {
  it('bounds the artwork by the short side and puts the controls beside it', () => {
    expect(artSize({ phoneLandscape: true })).toBe(LANDSCAPE_ART);
    expect(artSize({ phoneLandscape: false })).toContain('100dvh');
    // The reserve covers the grid padding, title block, seek line and transport
    // under the artwork: under-reserving pushed them below the fold (the lyric
    // preview clipped at the window's bottom edge, transport unreachable).
    expect(artSize({ phoneLandscape: false })).toContain('100dvh - 400px - var(--extra-rows)');
    // Whitespace around calc()'s minuses is required by the CSS tokenizer —
    // `100dvh-400px` is one invalid dimension unit, which made --art invalid
    // at computed-value time and collapsed the two-column lyrics grid (the
    // panel dropped under the player, mostly off-screen) on desktop. This
    // string bypasses the build's calc normalization, so the test guards it.
    expect(artSize({ phoneLandscape: false })).not.toMatch(/\d(dvh|vh|vw|px|%)-/);
    const section = playerColumnClass({ theater: false, column: false, phoneLandscape: true });
    expect(section).toContain('flex-row');
    expect(section).toContain('self-stretch');
    expect(playerControlsClass({ phoneLandscape: true })).toContain('flex-1');
    expect(playerControlsClass({ phoneLandscape: false })).not.toContain('flex-1');
  });

  it('shares the width with lyrics or Up Next instead of stacking them under', () => {
    const withColumn = playerGridClass({ theater: false, column: true, phoneLandscape: true });
    expect(withColumn).toContain('grid-cols-[minmax(0,1fr)_minmax(0,1fr)]');
    expect(withColumn).not.toContain('max-md:grid-rows');
  });
});

describe('the portrait phone artwork', () => {
  it('takes the phone width, not the desktop 32vw that stranded the controls mid-screen', () => {
    const phone = artSize({ phoneLandscape: false, phonePortrait: true });
    expect(phone).toContain('84vw');
    expect(phone).toContain('420px');
    // Same load-bearing spacing as the desktop formula (see artSize).
    expect(phone).toContain('100dvh - 400px - var(--extra-rows)');
    expect(phone).not.toMatch(/\d(dvh|vh|vw|px|%)-/);
  });

  it('lets a phone on its side keep the short-side bound', () => {
    expect(artSize({ phoneLandscape: true, phonePortrait: true })).toBe(LANDSCAPE_ART);
  });
});
