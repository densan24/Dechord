import { useCallback, useState } from 'react';
import { Menu, MenuHeader, MenuItem, MenuSeparator } from '@/components/Menu';
import { qualityLabel, setVideoOn, setVideoQuality, useVideo } from '@/state/video';

/** Resolution ladder shown before a video is loaded (audio-only by default). */
const DEFAULT_HEIGHTS = [144, 240, 360, 480, 720, 1080, 1440, 2160];

/**
 * The player's audio/video choice, in the full-screen player beside the
 * full-screen button. Audio-only is the default: no music-video picture is
 * streamed until the listener picks a video quality here. Once video is on,
 * the box shows the rendition on screen ("360p", "480p", "HD", "FullHD",
 * "2K", "4K") and opens the list of the heights this video offers.
 *
 * The label is see-through: it blends additively with the box's own blurred
 * sample of the picture behind it (mix-blend-mode: plus-lighter), so the video
 * shows through the letters and they take its colour, and it morphs from one
 * reading to the next rather than cutting.
 */
export function VideoQuality({ className = '' }: { className?: string }) {
  const videoOn = useVideo((s) => s.videoOn);
  const heights = useVideo((s) => s.heights);
  const quality = useVideo((s) => s.quality);
  const activeHeight = useVideo((s) => s.activeHeight);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);

  // A picked height the video doesn't offer plays the best it has, and the box
  // says so. The pick itself is kept for the next video that can meet it.
  const selected = quality === 'auto' || !heights.includes(quality) ? activeHeight : quality;
  const label = !videoOn ? 'Audio' : selected ? qualityLabel(selected) : 'Auto';
  const choices = heights.length >= 2 ? heights : DEFAULT_HEIGHTS;

  return (
    <>
      <button
        className={`grid h-7 min-w-11 place-items-center overflow-hidden rounded-[8px] bg-white/10 px-2 [backdrop-filter:saturate(1.8)_blur(18px)] [interpolate-size:allow-keywords] [transition:width_0.3s_ease,background-color_0.1s_ease-in,opacity_0.3s_ease] hover:bg-white/20 ${className}`}
        aria-haspopup="menu"
        aria-label={`Video quality: ${!videoOn ? 'Audio only' : quality === 'auto' ? `Auto (${label})` : label}`}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        {/* Keyed on the reading, so each new one melts in over the last. */}
        <span
          key={label}
          className="animate-morph type-[700_11px/14px] tracking-[0.04em] text-white/70 tabular-nums mix-blend-plus-lighter motion-reduce:animate-none"
        >
          {label}
        </span>
      </button>
      {anchor && (
        <Menu anchor={anchor} placement="below-end" onClose={close} label="Video quality">
          <MenuItem
            checked={!videoOn}
            description="No video stream; music plays from its audio cut"
            onSelect={() => (close(), setVideoOn(false))}
          >
            Audio only
          </MenuItem>
          <MenuSeparator />
          <MenuHeader>Video quality</MenuHeader>
          <MenuItem
            checked={videoOn && quality === 'auto'}
            trailing={videoOn && selected ? qualityLabel(selected) : undefined}
            onSelect={() => (close(), setVideoOn(true), setVideoQuality('auto'))}
          >
            Auto
          </MenuItem>
          {choices.map((height) => (
            <MenuItem
              key={height}
              checked={videoOn && quality !== 'auto' && selected === height}
              trailing={`${height}p`}
              onSelect={() => (close(), setVideoOn(true), setVideoQuality(height))}
            >
              {qualityLabel(height)}
            </MenuItem>
          ))}
        </Menu>
      )}
    </>
  );
}
