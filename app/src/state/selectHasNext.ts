import type { usePlayer } from './player';

/** Whether Next has somewhere to go: the queue, repeat, or AutoPlay's supply. */
export const selectHasNext = (s: ReturnType<typeof usePlayer.getState>): boolean =>
  s.index + 1 < s.queue.length || s.repeat !== 'off' || (s.autoplay && s.index >= 0);
