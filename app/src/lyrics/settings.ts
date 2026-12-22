import { create } from 'zustand';
import { LYRICS_SOURCES, orderedSources, type LyricsSourceId } from './sources';

export const MIN_LYRICS_OFFSET_MS = -5_000;
export const MAX_LYRICS_OFFSET_MS = 5_000;
export const LYRICS_OFFSET_STEP_MS = 100;

export function normalizeLyricsOffsetMs(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(MIN_LYRICS_OFFSET_MS, Math.min(MAX_LYRICS_OFFSET_MS, Math.round(value)));
}

/** Shifts playback time by user offset: positive values delay lyrics, negative bring them forward. */
export function adjustedLyricsPositionMs(positionMs: number, offsetMs: number): number {
  return Math.max(0, positionMs - offsetMs);
}

/** Inverts [adjustedLyricsPositionMs] so tapping a lyric seeks the audio to match the displayed offset. */
export function adjustedLyricsSeekTargetSec(lineTimeMs: number, offsetMs: number): number {
  return Math.max(0, (lineTimeMs + offsetMs) / 1000);
}

export function formatLyricsOffset(offsetMs: number): string {
  const sec = offsetMs / 1000;
  return `${sec >= 0 ? '+' : ''}${sec.toFixed(1)} s`;
}

/**
 * Which lyric providers are asked, and in what order (the desktop's lyric
 * settings). Kept in localStorage and synced to desktop config/settings.json.
 */
interface LyricsSettings {
  order: LyricsSourceId[];
  disabled: LyricsSourceId[];
  /** Keep looking past a line-timed answer for a word-timed one (LyricsRepository.prioritizeSyllableSync). */
  preferSyllables: boolean;
  /** Positive values delay synced lyrics; negative values bring them forward. */
  offsetMs: number;
  /** Show the line being sung above the full player's seek bar. */
  preview: boolean;
  setEnabled: (id: LyricsSourceId, on: boolean) => void;
  move: (id: LyricsSourceId, by: -1 | 1) => void;
  setPreferSyllables: (on: boolean) => void;
  setOffsetMs: (ms: number) => void;
  setPreview: (on: boolean) => void;
  hydrate: (saved: Partial<Saved>) => void;
  reset: () => void;
}

const KEY = 'dechord:lyrics';
type Saved = Pick<LyricsSettings, 'order' | 'disabled' | 'preferSyllables' | 'offsetMs' | 'preview'>;
const OFFERED = new Set<string>(LYRICS_SOURCES.map((s) => s.id));

const DEFAULTS: Saved = {
  order: LYRICS_SOURCES.map((s) => s.id),
  disabled: [],
  preferSyllables: false,
  offsetMs: 0,
  preview: true,
};

function sanitize(saved: Partial<Saved>): Saved {
  return {
    order: orderedSources(saved.order ?? DEFAULTS.order),
    disabled: (saved.disabled ?? DEFAULTS.disabled).filter((id): id is LyricsSourceId => OFFERED.has(id)),
    preferSyllables: typeof saved.preferSyllables === 'boolean' ? saved.preferSyllables : DEFAULTS.preferSyllables,
    offsetMs: typeof saved.offsetMs === 'number' ? normalizeLyricsOffsetMs(saved.offsetMs) : DEFAULTS.offsetMs,
    preview: typeof saved.preview === 'boolean' ? saved.preview : DEFAULTS.preview,
  };
}

function load(): Saved {
  try {
    return sanitize(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>);
  } catch {
    return DEFAULTS;
  }
}

export const useLyricsSettings = create<LyricsSettings>()((set, get) => {
  const save = (change: Partial<Saved>) => {
    set(change);
    const { order, disabled, preferSyllables, offsetMs, preview } = get();
    localStorage.setItem(KEY, JSON.stringify({ order, disabled, preferSyllables, offsetMs, preview }));
  };
  return {
    ...load(),
    setEnabled: (id, on) => save({ disabled: on ? get().disabled.filter((d) => d !== id) : [...new Set([...get().disabled, id])] }),
    move: (id, by) => {
      const order = [...get().order];
      const at = order.indexOf(id);
      const to = at + by;
      if (at < 0 || to < 0 || to >= order.length) return;
      [order[at], order[to]] = [order[to]!, order[at]!];
      save({ order });
    },
    setPreferSyllables: (preferSyllables) => save({ preferSyllables }),
    setOffsetMs: (value) => {
      const normalized = normalizeLyricsOffsetMs(value);
      if (normalized !== get().offsetMs) save({ offsetMs: normalized });
    },
    setPreview: (preview) => save({ preview }),
    hydrate: (saved) => {
      const { order, disabled, preferSyllables, offsetMs, preview } = get();
      save(sanitize({ order, disabled, preferSyllables, offsetMs, preview, ...saved }));
    },
    reset: () => save({ order: DEFAULTS.order, disabled: DEFAULTS.disabled, preferSyllables: DEFAULTS.preferSyllables, preview: DEFAULTS.preview }),
  };
});

/** The sources that will be asked, in the order they're asked. */
export function enabledSources(): LyricsSourceId[] {
  const { order, disabled } = useLyricsSettings.getState();
  return order.filter((id) => !disabled.includes(id));
}
