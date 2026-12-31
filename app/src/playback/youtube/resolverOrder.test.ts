// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { config } from '@/config';
import { clientsFor, coolClient, excludeClient, onSessionChanged, DEBUG_CLIENTS_KEY } from './resolver';

/**
 * Regression: on platforms that are their own bridge the walk used to lead
 * with WEB (SABR + BotGuard) even though the desktop header rules and the
 * Android MediaProxy let the page fetch googlevideo directly — the same
 * reason Anora (the native BitChord port) plays only direct-URL clients.
 * One stalled BotGuard/SABR session per tap is what left tracks loading.
 */

const mutableConfig = config as unknown as { desktop: boolean };

beforeEach(() => {
  mutableConfig.desktop = false;
  Reflect.deleteProperty(window, 'dechordNative');
  Reflect.deleteProperty(window, DEBUG_CLIENTS_KEY);
  localStorage.removeItem(DEBUG_CLIENTS_KEY);
  onSessionChanged();
});

describe('client walk order', () => {
  it('leads with WEB in a plain browser (SABR is its only path)', () => {
    expect(clientsFor('browser-track')).toEqual(['WEB', 'MWEB', 'VISIONOS', 'TV']);
  });

  it('leads with the direct client on desktop', () => {
    mutableConfig.desktop = true;
    expect(clientsFor('desktop-track')).toEqual(['VISIONOS', 'WEB', 'MWEB', 'TV']);
  });

  it('leads with the direct client in the Android shell', () => {
    Object.assign(window, { dechordNative: true });
    expect(clientsFor('native-track')).toEqual(['VISIONOS', 'WEB', 'MWEB', 'TV']);
  });

  it('keeps the signed-in order (web clients first) whatever the platform', () => {
    mutableConfig.desktop = true;
    expect(clientsFor('signed-track', true)).toEqual(['WEB', 'MWEB', 'VISIONOS', 'TV']);
  });

  it('drops an excluded direct client and still reaches the SABR fallbacks', () => {
    mutableConfig.desktop = true;
    excludeClient('excluded-track', 'VISIONOS', 'test refusal');
    expect(clientsFor('excluded-track')).toEqual(['WEB', 'MWEB', 'TV']);
  });

  it('asks them all again when every client is excluded, rather than leaving the track dead', () => {
    mutableConfig.desktop = true;
    for (const client of clientsFor('refused-track')) excludeClient('refused-track', client, 'test refusal');
    expect(clientsFor('refused-track')).toEqual(['VISIONOS', 'WEB', 'MWEB', 'TV']);
  });
});

/**
 * Four Windows debug logs (2026-12-31, four different songs) all show the same
 * thing: signed-in WEB starts (first audio in 2–3 s) and ~5.6 s later the media
 * pipeline dies (Shaka 3014/3016), then signed-in MWEB picks the track up at
 * the same second and plays on. WEB was excluded "for this track" only, so the
 * next song led with WEB again and died at 5.6 s again: a restart and a couple
 * of seconds of silence at the start of every song.
 */
describe('a client that just died in the media pipeline', () => {
  it('is not asked first for the next track', () => {
    // Playing signed in: WEB died at 5.6s, the track went on over MWEB.
    coolClient('WEB', 'Shaka 3014; at 5.6s, buffered to 0.0s', true);
    expect(clientsFor('next-track', true)).toEqual(['MWEB', 'VISIONOS', 'TV', 'WEB']);
  });

  it('is left for the anonymous walk alone, which the signed-in one does not speak for', () => {
    coolClient('WEB', 'Shaka 3016; at 5.7s', true);
    expect(clientsFor('anon-track')).toEqual(['WEB', 'MWEB', 'VISIONOS', 'TV']);
  });

  it('is still asked when every other client has cooled too, rather than leaving the track dead', () => {
    for (const client of clientsFor('dead-track', true)) coolClient(client, 'Shaka 3014', true);
    expect(clientsFor('dead-track', true)).toEqual(['WEB', 'MWEB', 'VISIONOS', 'TV']);
  });

  it('is asked again once signing in or out, which changes what YouTube will serve', () => {
    coolClient('WEB', 'Shaka 3014', true);
    onSessionChanged();
    expect(clientsFor('after-sign-in', true)).toEqual(['WEB', 'MWEB', 'VISIONOS', 'TV']);
  });
});
