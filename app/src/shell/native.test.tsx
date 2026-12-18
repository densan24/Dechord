// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/extension/useExtension', () => ({
  extensionQueryKey: ['extension', 'detect'],
  useExtension: () => ({ state: 'missing' }),
}));

import { config } from '@/config';
import { useYouTubeReady } from '@/data/music/queries';
import { installNativeShell } from './native';

type NativeWindow = Window & {
  Capacitor?: { Plugins: { DechordProxy: { base: () => Promise<{ base: string }> } } };
  dechordNative?: boolean;
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function ReadinessProbe({ onRead }: { onRead: (value: ReturnType<typeof useYouTubeReady>) => void }) {
  onRead(useYouTubeReady());
  return null;
}

describe('Android native-shell bootstrap', () => {
  let host: HTMLDivElement;
  let root: Root;
  let originalFetch: typeof window.fetch;
  let originalOpen: typeof XMLHttpRequest.prototype.open;

  beforeEach(() => {
    const nativeWindow = window as NativeWindow;
    delete nativeWindow.Capacitor;
    delete nativeWindow.dechordNative;
    originalFetch = window.fetch;
    originalOpen = XMLHttpRequest.prototype.open;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    window.fetch = originalFetch;
    XMLHttpRequest.prototype.open = originalOpen;
    const nativeWindow = window as NativeWindow;
    delete nativeWindow.Capacitor;
    delete nativeWindow.dechordNative;
  });

  it('recognizes a successful shell install after config and the app module graph loaded', async () => {
    const nativeWindow = window as NativeWindow;
    const base = 'http://127.0.0.1:43210';

    // Imports above evaluate config before the Android plugin is available.
    expect(config.native).toBe(false);
    const readiness = vi.fn();
    act(() => root.render(<ReadinessProbe onRead={readiness} />));
    expect(readiness).toHaveBeenLastCalledWith({ ready: false, missing: true });

    nativeWindow.Capacitor = {
      Plugins: { DechordProxy: { base: vi.fn().mockResolvedValue({ base }) } },
    };
    expect(await installNativeShell()).toEqual({ proxyBase: base });
    expect(config.native).toBe(true);

    act(() => root.render(<ReadinessProbe onRead={readiness} />));
    expect(readiness).toHaveBeenLastCalledWith({ ready: true, missing: false });
  });
});
