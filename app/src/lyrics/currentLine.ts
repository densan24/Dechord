import type { LyricLine } from './model';

/** Silence after a line's last word before the preview calls it instrumental, and how long it must last. */
const AFTER_MS = 1000;
const GAP_MS = 5000;

/**
 * The line being sung at [positionMs], or null through an instrumental stretch
 * (before the first line, on a blank line, or in a long gap after one ends).
 * [lines] are in time order.
 */
export function currentLine(lines: LyricLine[], positionMs: number): string | null {
  let i = -1;
  while (i + 1 < lines.length && lines[i + 1]!.timeMs <= positionMs) i++;
  const line = lines[i];
  if (!line?.text.trim()) return null;
  const sungUntil = line.sungUntilMs ?? line.words.at(-1)?.endMs ?? null;
  const next = lines[i + 1]?.timeMs ?? Infinity;
  if (sungUntil !== null && positionMs > sungUntil + AFTER_MS && next - sungUntil > GAP_MS) return null;
  return line.text.trim();
}
