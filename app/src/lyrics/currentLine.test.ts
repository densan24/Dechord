import { describe, expect, it } from 'vitest';
import { currentLine } from './currentLine';
import type { LyricLine } from './model';

const line = (timeMs: number, text: string, sungUntilMs: number | null = null): LyricLine => ({
  timeMs,
  text,
  words: [],
  sungUntilMs,
  background: null,
  alignment: 'start',
});

const lines = [line(5000, 'First', 8000), line(9000, 'Second'), line(12000, ''), line(20000, 'Third', 22000), line(60000, 'Last')];

describe('currentLine', () => {
  it('is silent before the first line', () => {
    expect(currentLine(lines, 4999)).toBeNull();
    expect(currentLine([], 0)).toBeNull();
  });

  it('holds the last line that started', () => {
    expect(currentLine(lines, 5000)).toBe('First');
    expect(currentLine(lines, 8900)).toBe('First'); // ends at 8 s, but the next starts soon
    expect(currentLine(lines, 11999)).toBe('Second');
  });

  it('shows a blank line, and a long gap after a line ends, as instrumental', () => {
    expect(currentLine(lines, 15000)).toBeNull();
    expect(currentLine(lines, 22500)).toBe('Third');
    expect(currentLine(lines, 24000)).toBeNull(); // sung until 22 s, nothing until 60 s
    expect(currentLine(lines, 60000)).toBe('Last');
  });

  it('takes the end of a word-timed line from its last word', () => {
    const worded: LyricLine = { ...line(1000, 'Hey now'), words: [{ startMs: 1000, endMs: 2000, text: 'Hey now', syllables: [] }] };
    expect(currentLine([worded], 2500)).toBe('Hey now');
    expect(currentLine([worded], 4000)).toBeNull();
  });
});
