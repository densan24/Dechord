// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Regression: `setup()` used to run the whole BotGuard pipeline (challenge,
 * interpreter, WASM, snapshot) before discovering that no layer could carry
 * YouTube's Origin for GenerateIT — so every tap in a plain browser paid for
 * doomed work and still ended in "needs the extension". With no bridge and no
 * platform the setup must refuse before touching the network; on desktop and
 * Android it must go straight to a plain fetch.
 */

const cfg = vi.hoisted(() => ({ desktop: false, native: false }));

vi.mock('@/config', () => ({ config: cfg }));
vi.mock('@/extension/bridge', () => ({ getBridge: () => null }));

import { botguard } from './botguard';

const fetchMock = vi.fn(async () => ({
  ok: true,
  status: 200,
  json: async () => [],
  text: async () => '[]',
}));

beforeEach(() => {
  cfg.desktop = false;
  cfg.native = false;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

describe('botguard with no extension bridge', () => {
  it('fails fast in a plain browser: no Create, no GenerateIT, no challenge work', async () => {
    await expect(botguard.mint('video123456')).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('runs the platform path on desktop: the challenge goes out over plain fetch', async () => {
    cfg.desktop = true;
    await botguard.mint('video123456');
    // mint() retries a failed setup once, so the challenge may go out twice.
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(1);
    for (const call of fetchMock.mock.calls as unknown as [string, RequestInit][]) {
      expect(call[0]).toContain('/api/jnn/v1/Create');
      expect(call[1].method).toBe('POST');
      expect(String(call[1].body)).toContain('O43z0dpjhgX20SCx4KAo');
      // A stalled challenge must abort: no signal means a wedged init promise
      // and every later tap stuck on "loading".
      expect(call[1].signal).toBeTruthy();
    }
  });

  it('runs the platform path in the Android shell too', async () => {
    cfg.native = true;
    await botguard.mint('video123456');
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(1);
    for (const call of fetchMock.mock.calls as unknown as [string, RequestInit][]) {
      expect(call[0]).toContain('/api/jnn/v1/Create');
      expect(String(call[1].body)).toContain('O43z0dpjhgX20SCx4KAo');
    }
  });
});
