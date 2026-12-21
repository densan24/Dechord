import { afterEach, describe, expect, it, vi } from 'vitest';
import { withTimeout } from './withTimeout';

afterEach(() => {
  vi.useRealTimers();
});

describe('withTimeout', () => {
  it('passes through a promise that settles in time', async () => {
    vi.useFakeTimers();
    const result = withTimeout(Promise.resolve('ok'), 10_000, 'too slow');
    await vi.advanceTimersByTimeAsync(9_999);
    await expect(result).resolves.toBe('ok');
  });

  it('rejects with the given message when the deadline passes first', async () => {
    vi.useFakeTimers();
    const never = new Promise<string>(() => {});
    const result = withTimeout(never, 15_000, 'player request timed out (WEB)');
    const assertion = expect(result).rejects.toThrow('player request timed out (WEB)');
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
  });

  it('propagates the original rejection before the deadline', async () => {
    vi.useFakeTimers();
    const failure = Promise.reject(new Error('upstream refused'));
    const result = withTimeout(failure, 15_000, 'too slow');
    const assertion = expect(result).rejects.toThrow('upstream refused');
    await vi.advanceTimersByTimeAsync(0);
    await assertion;
  });

  it('does not reject after the winner settled (timer cleared)', async () => {
    vi.useFakeTimers();
    await withTimeout(Promise.resolve(1), 1_000, 'too slow');
    // If the timer were left armed it would fire into a settled promise and
    // surface as an unhandled rejection.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
