// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const HEADPHONES = { deviceId: 'hp', kind: 'audiooutput', label: 'Headphones (USB)' };
const SPEAKERS = { deviceId: 'sp', kind: 'audiooutput', label: 'Speakers' };
const SYSTEM = { deviceId: 'default', kind: 'audiooutput', label: 'Default - Speakers' };
const MICROPHONE = { deviceId: 'mic', kind: 'audioinput', label: 'Microphone' };

let connected: { deviceId: string; kind: string; label: string }[];
const media = Object.assign(new EventTarget(), { enumerateDevices: async () => connected });
const sink = () => ({ at: '', setSinkId: vi.fn(async function (this: { at: string }, id: string) { this.at = id; }) });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const change = async (devices: typeof connected) => {
  connected = devices;
  media.dispatchEvent(new Event('devicechange'));
  await settle();
};

/** As after a restart of the app: only what is stored is left. */
async function start() {
  vi.resetModules();
  return import('./outputDevice');
}

beforeEach(() => {
  localStorage.clear();
  connected = [SYSTEM, SPEAKERS, HEADPHONES, MICROPHONE];
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: media });
  Object.defineProperty(HTMLMediaElement.prototype, 'setSinkId', { configurable: true, value: async () => {} });
});

describe('the device the music plays through', () => {
  it('is the system’s until another is picked, which every deck then uses, also after a restart', async () => {
    const first = await start();
    const decks = [sink(), sink()];
    await first.routeOutput(decks);
    expect(decks.map((d) => d.setSinkId.mock.calls)).toEqual([[], []]);
    const devices = await first.outputDevices();
    expect(devices).toEqual([{ id: 'sp', name: 'Speakers' }, { id: 'hp', name: 'Headphones (USB)' }]);
    await first.chooseOutput(devices[1]!);
    expect(decks.map((d) => d.at)).toEqual(['hp', 'hp']);

    const again = await start();
    const later = sink();
    await again.routeOutput([later]);
    expect(later.at).toBe('hp');
    await again.chooseOutput(null);
    expect(later.at).toBe('');
    expect((await start()).useOutputDevice.getState().choice).toBeNull();
  });

  it('is found by its name when Chromium has given it a new id since', async () => {
    await (await start()).chooseOutput({ id: 'hp', name: 'Headphones (USB)' });
    connected = [SYSTEM, SPEAKERS, { ...HEADPHONES, deviceId: 'hp-again' }];
    const output = await start();
    const deck = sink();
    await output.routeOutput([deck]);
    expect(deck.at).toBe('hp-again');
  });

  it('follows the sound into the mixing graph', async () => {
    const output = await start();
    await output.routeOutput([sink()]);
    await output.chooseOutput({ id: 'hp', name: 'Headphones (USB)' });
    const graph = sink();
    await output.routeOutput([graph]);
    expect(graph.at).toBe('hp');
  });

  it('is the system’s while the chosen one is unplugged, and the chosen one again when it is back', async () => {
    const output = await start();
    const deck = sink();
    await output.routeOutput([deck]);
    await output.chooseOutput({ id: 'hp', name: 'Headphones (USB)' });
    await change([SYSTEM, SPEAKERS]);
    expect(deck.at).toBe('');
    expect(output.useOutputDevice.getState()).toMatchObject({ choice: { id: 'hp' }, refused: false });
    await change([SYSTEM, SPEAKERS, HEADPHONES]);
    expect(deck.at).toBe('hp');
  });

  it('is the system’s, and says so, when the chosen one won’t open', async () => {
    const output = await start();
    const deck = sink();
    deck.setSinkId.mockImplementation(async function (this: { at: string }, id: string) {
      if (id) throw new DOMException('no', 'AbortError');
      this.at = id;
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await output.routeOutput([deck]);
    await output.chooseOutput({ id: 'hp', name: 'Headphones (USB)' });
    expect(deck.at).toBe('');
    expect(output.useOutputDevice.getState().refused).toBe(true);
  });
});

it('offers nothing where a page can’t choose: a phone’s WebView, or a tab that may not know the names', async () => {
  connected = [{ deviceId: '', kind: 'audiooutput', label: '' }];
  expect(await (await start()).outputDevices()).toEqual([]);
  Reflect.deleteProperty(HTMLMediaElement.prototype, 'setSinkId');
  connected = [SPEAKERS];
  expect(await (await start()).outputDevices()).toEqual([]);
});
