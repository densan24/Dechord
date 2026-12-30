import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let userData = '';
const handlers = new Map<string, (...args: unknown[]) => unknown>();
const listeners = new Map<string, (...args: unknown[]) => void>();
const sent: unknown[] = [];

vi.mock('electron', () => ({
  app: { getPath: () => userData, getVersion: () => '1.12.0' },
  BrowserWindow: class {},
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler),
    on: (channel: string, listener: (...args: unknown[]) => void) => listeners.set(channel, listener),
  },
  net: { fetch: () => Promise.reject(new Error('offline')) },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: () => Buffer.alloc(0), decryptString: () => '' },
}));

const { serveScrobbling } = await import('./scrobble');

const fromPage = () => true;
const page = { sender: {}, senderFrame: null };
const invoke = (channel: string, ...args: unknown[]) => handlers.get(channel)!(page, ...args);

beforeEach(() => {
  userData = mkdtempSync(join(tmpdir(), 'dechord-scrobble-'));
  handlers.clear();
  listeners.clear();
  sent.length = 0;
  serveScrobbling(() => ({ isDestroyed: () => false, webContents: { send: (_channel: string, value: unknown) => sent.push(value) } }) as never, fromPage);
});

afterEach(() => {
  rmSync(userData, { recursive: true, force: true });
});

describe('scrobbling in the main process', () => {
  it('starts with nothing connected and the standard rules', () => {
    const snapshot = invoke('dechord-scrobble:snapshot') as { lastfm: { connected: boolean; available: boolean }; pending: number; rules: unknown };
    expect(snapshot.lastfm.connected).toBe(false);
    expect(snapshot.pending).toBe(0);
    expect(snapshot.rules).toEqual({ minDurationSec: 30, delayPercent: 0.5, delaySeconds: 180 });
  });

  it('keeps the rules from Settings, clamped, and pushes the new snapshot to the page', () => {
    const snapshot = invoke('dechord-scrobble:set', { rules: { minDurationSec: 9999, delayPercent: 0, delaySeconds: 1 } }) as { rules: unknown };
    expect(snapshot.rules).toEqual({ minDurationSec: 600, delayPercent: 0.1, delaySeconds: 30 });
    expect(sent.length).toBeGreaterThan(0);
    const saved = JSON.parse(readFileSync(join(userData, 'dechord-scrobbling.json'), 'utf8')) as { rules: unknown };
    expect(saved.rules).toEqual({ minDurationSec: 600, delayPercent: 0.1, delaySeconds: 30 });
  });

  it('queues nothing for a service nobody is signed in to', () => {
    const before = invoke('dechord-scrobble:snapshot') as { pending: number };
    listeners.get('dechord-scrobble:listen')!(
      page,
      { track: { title: 'T', artist: 'A', album: null, durationSec: 200 }, startedAt: 1_700_000_000, services: ['lastfm'] },
      undefined,
    );
    expect((invoke('dechord-scrobble:snapshot') as { pending: number }).pending).toBe(before.pending);
  });

  it('turns down a page that is not the app', () => {
    serveScrobbling(() => null, () => false);
    expect(handlers.get('dechord-scrobble:snapshot')!(page)).toBeNull();
  });
});
