/**
 * Rejects with an Error if `promise` has not settled within `ms`.
 *
 * The playback path is full of network awaits (BotGuard challenge, InnerTube
 * player request, GenerateIT) that have no timeout of their own: one stalled
 * connection used to pin every later tap on "loading", because the shared
 * BotGuard init promise and the per-track player request would wait forever.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
