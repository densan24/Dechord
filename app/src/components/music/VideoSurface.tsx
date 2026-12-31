import { useLayoutEffect, useRef } from 'react';
import { claimVideoSurface, useVideo, type VideoFit, type VideoSurfaceMode } from '@/state/video';

/**
 * Where the playing music video shows (state/video.ts). While mounted and
 * video is opted into, it holds the one <video> element, unless a surface
 * mounted after it took it; with no surface claimed, the picture isn't
 * streamed at all and playback stays audio-only.
 */
export function VideoSurface({
  fit = 'cover',
  mode = 'full',
  className,
}: {
  fit?: VideoFit;
  mode?: VideoSurfaceMode;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const videoOn = useVideo((s) => s.videoOn);
  useLayoutEffect(() => (videoOn ? claimVideoSurface(host.current!, fit, mode) : undefined), [videoOn, fit, mode]);
  return <div ref={host} className={className} aria-hidden="true" />;
}
