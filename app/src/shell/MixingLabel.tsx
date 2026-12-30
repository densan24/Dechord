import { useEffect, useRef } from 'react';
import type { MouseEvent } from 'react';
import { getMixBeat, usePlayer } from '@/state/player';
import { useUi } from '@/state/ui';
import { MIXING_CHARS, MIX_RIPPLE_SEC, mixCharStyle, mixPhaseStep } from './mixRipple';

interface MixingLabelProps {
  className?: string;
  /** The compact players set this: the word is smaller and lifts less. */
  compact?: boolean;
}

/**
 * "Mixing", spelled with the ripple that runs out from its middle while an
 * Automix blend is on. It opens the Automix overview when tapped, as the
 * full-screen label always has. The letters are styled straight from the
 * frame clock, so no React state ticks for the animation.
 */
export function MixingLabel({ className = '', compact = false }: MixingLabelProps) {
  const mixing = usePlayer((s) => s.mixing);
  const chars = useRef<(HTMLSpanElement | null)[]>([]);
  const phase = useRef(0);

  useEffect(() => {
    if (!mixing) {
      for (const el of chars.current) {
        if (!el) continue;
        el.style.transform = '';
        el.style.opacity = '';
      }
      return;
    }
    let frame = 0;
    let last = performance.now();
    const draw = () => {
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      phase.current = mixPhaseStep(phase.current, getMixBeat()?.phase ?? null, dt, MIX_RIPPLE_SEC);
      chars.current.forEach((el, index) => {
        if (!el) return;
        const style = mixCharStyle(phase.current, MIXING_CHARS[index]!.lag);
        el.style.transform = style.transform;
        el.style.opacity = String(style.opacity);
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [mixing]);

  const onClick = (e: MouseEvent<HTMLSpanElement>) => {
    // Same target as the old label: the Automix overview, only while blending.
    if (!usePlayer.getState().mixing) return;
    e.stopPropagation();
    useUi.getState().setAutomixOverviewOpen(true);
  };

  return (
    <span
      role="button"
      tabIndex={-1}
      onClick={onClick}
      aria-hidden="true"
      data-compact={compact ? '' : undefined}
      data-active={mixing || undefined}
      className={`pointer-events-none opacity-0 transition-opacity duration-200 will-change-[opacity] data-active:pointer-events-auto data-active:cursor-pointer data-active:opacity-100 ${className}`}
    >
      <span className="inline-flex items-baseline text-primary">
        {MIXING_CHARS.map((entry, index) => (
          <span
            key={index}
            ref={(el) => {
              chars.current[index] = el;
            }}
            className="mix-char inline-block will-change-transform"
          >
            {entry.ch}
          </span>
        ))}
      </span>
    </span>
  );
}
