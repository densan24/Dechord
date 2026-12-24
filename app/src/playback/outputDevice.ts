import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { trackLog } from './trackLog';

/**
 * Which speaker or headphones Dechord plays through, when that isn't the one
 * the system uses. For the desktop app: Chromium can route a page's sound to
 * one device. A phone's WebView can't; there Android's own output button on the
 * media card does it, for every app alike.
 *
 * The choice outlives the device being unplugged: the music goes on through the
 * system's device meanwhile, and returns when the chosen one is back.
 */

export interface OutputDevice {
  id: string;
  name: string;
}

/** An <audio> element or an AudioContext; Chromium's take a device this way, which TypeScript knows only of the first. */
interface Sink {
  setSinkId?: (id: string) => Promise<void>;
}

const STORED = 'dechord:output-device';
/** The system's own entries in Chromium's list: the same devices over again. */
const ALIASES = new Set(['default', 'communications', '']);

function stored(): OutputDevice | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORED) ?? 'null') as OutputDevice | null;
    return typeof saved?.id === 'string' && typeof saved.name === 'string' ? saved : null;
  } catch {
    return null;
  }
}

/** The device picked, or null for the system's; and whether it is connected but wouldn't open. */
export const useOutputDevice = create<{ choice: OutputDevice | null; refused: boolean }>(() => ({ choice: stored(), refused: false }));

const canRoute = () =>
  typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype && !!navigator.mediaDevices?.enumerateDevices;

/** The devices there are now. Empty where the page can't route sound, or may not know their names (a browser tab). */
export async function outputDevices(): Promise<OutputDevice[]> {
  if (!canRoute()) return [];
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  return all
    .filter((device) => device.kind === 'audiooutput' && !ALIASES.has(device.deviceId) && device.label)
    .map((device) => ({ id: device.deviceId, name: device.label }));
}

/** [choice] among [devices]. By name when its id is gone: Chromium may give a device a new id each time the app starts. */
export function findOutput(choice: OutputDevice | null, devices: readonly OutputDevice[]): OutputDevice | null {
  if (!choice) return null;
  return devices.find((device) => device.id === choice.id) ?? devices.find((device) => device.name === choice.name) ?? null;
}

let sinks: readonly Sink[] = [];
let watching = false;
let run = 0;

/** Where the sound comes from: the player's elements, or the graph they go through once there is one. */
export async function routeOutput(from: readonly (Sink | AudioContext)[]): Promise<void> {
  sinks = from as readonly Sink[];
  if (!canRoute()) return;
  if (!watching) {
    watching = true;
    navigator.mediaDevices.addEventListener('devicechange', () => void apply());
  }
  if (useOutputDevice.getState().choice) await apply();
}

export async function chooseOutput(device: OutputDevice | null): Promise<void> {
  if (device) localStorage.setItem(STORED, JSON.stringify(device));
  else localStorage.removeItem(STORED);
  useOutputDevice.setState({ choice: device });
  await apply();
}

async function apply(): Promise<void> {
  const mine = ++run;
  const { choice } = useOutputDevice.getState();
  const there = choice && findOutput(choice, await outputDevices());
  if (mine !== run) return;
  const ok = await route(there ? there.id : '');
  if (mine !== run) return;
  // A device that is listed but won't open: the system's is better than silence.
  if (!ok && there) await route('');
  if (mine === run) useOutputDevice.setState({ refused: there !== null && !ok });
}

async function route(id: string): Promise<boolean> {
  try {
    await Promise.all(sinks.map((sink) => sink.setSinkId?.(id)));
    return true;
  } catch (error) {
    trackLog.w(`couldn't play through ${id ? 'the chosen device' : 'the system’s device'}: ${String(error)}`);
    return false;
  }
}

/** [outputDevices], kept up to date as devices come and go. */
export function useOutputDevices(): OutputDevice[] {
  const [devices, setDevices] = useState<OutputDevice[]>([]);
  useEffect(() => {
    if (!canRoute()) return;
    let gone = false;
    const refresh = () => void outputDevices().then((list) => !gone && setDevices(list));
    refresh();
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => {
      gone = true;
      navigator.mediaDevices.removeEventListener('devicechange', refresh);
    };
  }, []);
  return devices;
}
