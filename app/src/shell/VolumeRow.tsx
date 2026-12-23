import { VolumeIcon } from '@/components/icons/Transport';
import { config } from '@/config';
import { isRemote, usePlayer } from '@/state/player';
import { setSystemVolume, useSystemVolume } from './nativeDevice';
import { rangeLook } from './VolumeControl';

/**
 * The phone's volume row under the transport (Apple Music's, and BitChord's
 * PlayerVolumeSlider). In the app it moves the phone's media volume; in a
 * browser, or while this screen drives another device, the player's.
 */
export function VolumeRow() {
  const system = useSystemVolume(config.native && !isRemote());
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const level = system ?? (muted ? 0 : volume);
  return (
    <div className="flex h-11 items-center gap-3 text-secondary">
      <VolumeIcon level={0.25} size={16} />
      <input
        className={`h-11 min-w-0 flex-1 cursor-pointer appearance-none bg-transparent ${rangeLook}`}
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={level}
        aria-label="Volume"
        aria-valuetext={`${Math.round(level * 100)}%`}
        style={{ '--fill': `${level * 100}%` } as React.CSSProperties}
        onChange={(e) => {
          const next = Number(e.currentTarget.value);
          if (system === null) usePlayer.getState().setVolume(next);
          else setSystemVolume(next);
        }}
      />
      <VolumeIcon level={1} size={20} />
    </div>
  );
}
