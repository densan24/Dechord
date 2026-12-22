import { Music } from 'lucide-react';
import { useEffect, useState } from 'react';
import { currentLine } from '@/lyrics/currentLine';
import { adjustedLyricsPositionMs, useLyricsSettings } from '@/lyrics/settings';
import { useLyrics } from '@/lyrics/useLyrics';
import { getAudio, getAudioOutputDelaySec, getPlayhead } from '@/state/player';

/**
 * The line being sung, above the seek bar (BitChord's CurrentLyricStrip), or
 * why there isn't one. A tap opens the lyrics.
 */
export function LyricPreview({ onOpen }: { onOpen: () => void }) {
  const { data, isPending } = useLyrics();
  const offsetMs = useLyricsSettings((s) => s.offsetMs);
  const lines = data?.synced ? data.lines : null;
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    if (!lines) return;
    const tick = () => {
      // What is heard, as the lyrics panel reads it.
      const sec = (getPlayhead()?.sec ?? getAudio()?.currentTime ?? 0) - getAudioOutputDelaySec();
      setLine(currentLine(lines, adjustedLyricsPositionMs(Math.max(0, sec) * 1000, offsetMs)));
    };
    tick();
    const timer = window.setInterval(tick, 150);
    return () => window.clearInterval(timer);
  }, [lines, offsetMs]);

  const status = lines ? null : isPending ? 'Finding lyrics…' : data ? 'Lyrics aren’t time-synced' : 'No lyrics found';
  const instrumental = !status && line === null;
  const text = status ?? line ?? 'Instrumental';
  return (
    <button
      type="button"
      className={`mb-1 block h-7 w-full truncate rounded-[6px] text-left type-title-3 ${status ? 'text-tertiary' : 'text-secondary'}`}
      aria-label={`Show lyrics: ${text}`}
      onClick={onOpen}
    >
      {instrumental && <Music size={14} className="me-1.5 inline align-[-1px]" aria-hidden="true" />}
      <span dir="auto">{text}</span>
    </button>
  );
}
