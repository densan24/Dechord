import type {
  Bridge,
  BridgeEvent,
  BridgeMethod,
  CallOptions,
  DetectedExtension,
  ParamsOf,
  ResultOf,
  SpotifyAuthState,
} from '@dechord/shared/bridge';
import { BRIDGE_PROTOCOL } from '@dechord/shared/bridge';
import { extensionQueryKey } from '@/extension/useExtension';
import { queryClient } from '@/lib/queryClient';
import { nativeCall, nativeListen } from '@/shell/native';
import { installNativeSpotifyHost, nativeSpotifyReady } from './nativeHost';

/**
 * Spotify's bridge on the phone, seeded where the page looks for the
 * extension (the ['extension', 'detect'] query the desktop and browser
 * bridges also fill): the same answers extension/lib/dispatch.ts gives for
 * the spotify.* methods, served here by the same lib code running in the
 * page against nativeHost's `browser` shim — the desktop bargain, with the
 * APK's plugin underneath instead of Electron's session.
 *
 * Only Spotify is advertised. The rest of the extension's work (YouTube
 * sign-in, lyrics hosts, Discord) has phone answers of its own or none, and
 * useExtension keeps reporting "missing" on native for those, so their
 * prompts stay as they are; the Spotify hooks read this seed directly.
 */

type SpotifyLib = typeof import('../../../extension/lib/spotify');
let libPromise: Promise<SpotifyLib> | null = null;
function loadLib(): Promise<SpotifyLib> {
  libPromise ??= import('../../../extension/lib/spotify');
  return libPromise;
}

async function withTimeout<T>(timeoutMs: number | undefined, run: () => Promise<T>): Promise<T> {
  const limit = timeoutMs ?? 30_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer from Spotify within ${limit} ms`)), limit);
  });
  try {
    return await Promise.race([run(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

let installed = false;

/**
 * Probes the plugin, installs the host shim, and seeds the bridge. Returns
 * false — changing nothing — when this shell has no Spotify plugin.
 */
export async function installNativeSpotifyBridge(): Promise<boolean> {
  if (installed) return true;
  if (!(await nativeSpotifyReady())) return false;
  installNativeSpotifyHost();
  const lib = await loadLib();

  const listeners = new Set<(event: BridgeEvent) => void>();
  const emitAuthState = async (data?: SpotifyAuthState) => {
    const state = data ?? (await lib.authState().catch(() => null));
    if (!state) return;
    for (const listener of listeners) listener({ event: 'spotify.authState', data: state });
  };

  const bridge: Bridge = {
    transport: 'relay',
    async call<M extends BridgeMethod>(method: M, params: ParamsOf<M>, options?: CallOptions): Promise<ResultOf<M>> {
      const run = async (): Promise<unknown> => {
        switch (method) {
          case 'ping':
            return { version: 'android', protocol: BRIDGE_PROTOCOL, browser: 'chromium', capabilities: ['spotify'] };
          case 'spotify.authState': {
            if ((params as { refresh?: boolean }).refresh) lib.invalidateSession();
            return lib.authState();
          }
          case 'spotify.setConnected': {
            const state = await lib.setConnected((params as { connected: boolean }).connected === true);
            await emitAuthState(state);
            return state;
          }
          case 'spotify.signIn': {
            await nativeCall('DechordSpotify', 'openSignIn')?.catch(() => undefined);
            lib.invalidateSession();
            await emitAuthState();
            return {};
          }
          case 'spotify.playlists':
            return lib.playlists((params as { offset?: number }).offset ?? 0);
          case 'spotify.tracks': {
            const { playlistId, offset } = params as { playlistId: string; offset?: number };
            return lib.tracks(playlistId, offset ?? 0);
          }
          case 'spotify.playlist':
            return lib.playlistInfo((params as { playlistId: string }).playlistId);
          case 'spotify.searchTracks':
            return lib.searchTracks((params as { query: string }).query);
          case 'spotify.canvas':
            return { url: await lib.canvas((params as { trackId: string }).trackId) };
          default:
            throw new Error(`Spotify on Android can't ${method} yet`);
        }
      };
      return withTimeout(options?.timeoutMs, run) as Promise<ResultOf<M>>;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  // The sign-in page opening or closing, and a cleared session, are the
  // phone's cookie watcher: the cached tokens go, and the page is told.
  nativeListen('DechordSpotify', 'sessionChanged', () => {
    lib.invalidateSession();
    void emitAuthState();
  });

  const detected: DetectedExtension = {
    bridge,
    info: { version: 'android', protocol: BRIDGE_PROTOCOL, browser: 'chromium', capabilities: ['spotify'] },
  };
  queryClient.setQueryData(extensionQueryKey, detected);
  installed = true;
  return true;
}
