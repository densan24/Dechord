// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { config } from '@/config';
import { clientsFor, excludeClient, onSessionChanged, DEBUG_CLIENTS_KEY } from './resolver';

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
