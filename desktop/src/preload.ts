import { contextBridge, ipcRenderer } from 'electron';
import {
  BRIDGE_CHANNEL,
  errorResponse,
  isBridgeRequest,
  type BridgeEvent,
  type BridgeEventMessage,
} from '@dechord/shared/bridge';

/**
 * The desktop app's half of the bridge's relay transport, the one the
 * Firefox extension's content script (extension/entrypoints/relay.content.ts)
 * provides: the page's window messages go to the main process over IPC, and
 * the answers and pushes come back as window messages. The page's own code
 * (detectExtension, relayBridge) is unchanged.
 *
 * It runs in an isolated world, so the page can't reach ipcRenderer.
 */

/**
 * Tells the site it's the desktop app (app/src/config.ts), so it doesn't
 * ask for the extension, and gives its Settings page the app's own settings
 * (app/src/desktop.ts).
 */
contextBridge.exposeInMainWorld('dechordDesktop', {
  platform: process.platform,
  settings: {
    get: () => ipcRenderer.invoke('dechord-desktop:settings'),
    set: (change: unknown) => ipcRenderer.invoke('dechord-desktop:set-settings', change),
  },
  paths: {
    root: () => ipcRenderer.invoke('dechord-app:get-root'),
  },
  downloads: {
    save: (name: string, extension: string, bytes: Uint8Array) =>
      ipcRenderer.invoke('dechord-downloads:save', name, extension, bytes),
    saveLyrics: (name: string, extension: string, content: string) =>
      ipcRenderer.invoke('dechord-downloads:save-lyrics', name, extension, content),
    readLyrics: (path: string) => ipcRenderer.invoke('dechord-downloads:read-lyrics', path),
    saveAnimatedArt: (name: string, extension: string, bytes: Uint8Array) =>
      ipcRenderer.invoke('dechord-downloads:save-animated-art', name, extension, bytes),
    findAnimatedArt: (query: { songPath?: string | null; title?: string | null; artist?: string | null; album?: string | null }) =>
      ipcRenderer.invoke('dechord-downloads:find-animated-art', query),
    exists: (path: string) => ipcRenderer.invoke('dechord-downloads:exists', path),
    list: () => ipcRenderer.invoke('dechord-downloads:list'),
    remove: (path: string) => ipcRenderer.invoke('dechord-downloads:remove', path),
    reveal: (path: string | null) => ipcRenderer.invoke('dechord-downloads:reveal', path),
  },
  config: {
    get: () => ipcRenderer.invoke('dechord-config:get'),
    set: (patch: unknown) => ipcRenderer.invoke('dechord-config:set', patch),
  },
  playback: {
    get: () => ipcRenderer.invoke('dechord-playback:get'),
    set: (state: unknown) => ipcRenderer.invoke('dechord-playback:set', state),
    saveNow: (state: unknown) => ipcRenderer.send('dechord-playback:save-now', state),
    updateThumbar: (state: {
      hasTrack: boolean;
      playing: boolean;
      hasNext: boolean;
      shuffle: boolean;
      repeat: 'off' | 'all' | 'one';
    }) => ipcRenderer.send('dechord-playback:thumbar', state),
    onThumbarAction: (callback: (action: 'toggleShuffle' | 'previous' | 'togglePlay' | 'next' | 'cycleRepeat') => void) => {
      const handler = (_event: unknown, action: 'toggleShuffle' | 'previous' | 'togglePlay' | 'next' | 'cycleRepeat') =>
        callback(action);
      ipcRenderer.on('dechord-playback:thumbar-action', handler);
      return () => ipcRenderer.removeListener('dechord-playback:thumbar-action', handler);
    },
    updateTray: (state: {
      hasTrack: boolean;
      playing: boolean;
      hasNext: boolean;
      shuffle: boolean;
      repeat: 'off' | 'all' | 'one';
      muted: boolean;
      canRate: boolean;
      canRadio?: boolean;
      radioActive?: boolean;
      liked: boolean;
      title: string | null;
      artist: string | null;
      artworkUrl: string | null;
    }) => ipcRenderer.send('dechord-playback:tray', state),
    onTrayAction: (
      callback: (
        action:
          | 'togglePlay'
          | 'previous'
          | 'next'
          | 'toggleShuffle'
          | 'cycleRepeat'
          | 'repeatOff'
          | 'repeatAll'
          | 'repeatOne'
          | 'toggleMute'
          | 'toggleLike'
          | 'startRadio'
          | 'openArtist'
          | 'openSong',
      ) => void,
    ) => {
      const handler = (
        _event: unknown,
        action:
          | 'togglePlay'
          | 'previous'
          | 'next'
          | 'toggleShuffle'
          | 'cycleRepeat'
          | 'repeatOff'
          | 'repeatAll'
          | 'repeatOne'
          | 'toggleMute'
          | 'toggleLike'
          | 'startRadio'
          | 'openArtist'
          | 'openSong',
      ) => callback(action);
      ipcRenderer.on('dechord-playback:tray-action', handler);
      return () => ipcRenderer.removeListener('dechord-playback:tray-action', handler);
    },
    onTrayRpc: (
      callback: (request: { id: number; type: 'getPlaylists' } | { id: number; type: 'addToPlaylist'; playlistId: string }) => void,
    ) => {
      const handler = (
        _event: unknown,
        request: { id: number; type: 'getPlaylists' } | { id: number; type: 'addToPlaylist'; playlistId: string },
      ) => callback(request);
      ipcRenderer.on('dechord-playback:tray-rpc', handler);
      return () => ipcRenderer.removeListener('dechord-playback:tray-rpc', handler);
    },
    sendTrayRpcResult: (result: {
      id: number;
      ok: boolean;
      playlists?: { playlistId: string; title: string }[];
      error?: string;
    }) => ipcRenderer.send('dechord-playback:tray-rpc-result', result),
  },
  connect: {
    snapshot: () => ipcRenderer.invoke('dechord-connect:snapshot'),
    set: (change: unknown) => ipcRenderer.invoke('dechord-connect:set', change),
    pair: (id: string) => ipcRenderer.invoke('dechord-connect:pair', id),
    cancelPairing: () => ipcRenderer.invoke('dechord-connect:cancel-pairing'),
    forget: (id: string) => ipcRenderer.invoke('dechord-connect:forget', id),
    rescan: () => ipcRenderer.invoke('dechord-connect:rescan'),
    send: (id: string, message: unknown) => ipcRenderer.invoke('dechord-connect:send', id, message),
    onEvent: (callback: (event: unknown) => void) => {
      const handler = (_event: unknown, value: unknown) => callback(value);
      ipcRenderer.on('dechord-connect:event', handler);
      return () => ipcRenderer.removeListener('dechord-connect:event', handler);
    },
  },
  // Last.fm, ListenBrainz and Resonance scrobbling (desktop/src/scrobble.ts).
  scrobbling: {
    snapshot: () => ipcRenderer.invoke('dechord-scrobble:snapshot'),
    set: (change: unknown) => ipcRenderer.invoke('dechord-scrobble:set', change),
    connectLastfm: () => ipcRenderer.invoke('dechord-scrobble:lastfm-connect'),
    cancelLastfm: () => ipcRenderer.invoke('dechord-scrobble:lastfm-cancel'),
    connectListenBrainz: (token: string) => ipcRenderer.invoke('dechord-scrobble:listenbrainz-connect', token),
    connectResonance: (details: { server: string; username: string; apiKey: string }) =>
      ipcRenderer.invoke('dechord-scrobble:resonance-connect', details),
    disconnect: (service: string) => ipcRenderer.invoke('dechord-scrobble:disconnect', service),
    nowPlaying: (track: unknown, positionSec: number) => ipcRenderer.send('dechord-scrobble:now-playing', track, positionSec),
    listen: (play: unknown) => ipcRenderer.send('dechord-scrobble:listen', play),
    onChange: (callback: (snapshot: unknown) => void) => {
      const handler = (_event: unknown, value: unknown) => callback(value);
      ipcRenderer.on('dechord-scrobble:event', handler);
      return () => ipcRenderer.removeListener('dechord-scrobble:event', handler);
    },
  },
  updates: {
    snapshot: () => ipcRenderer.invoke('dechord-update:snapshot'),
    check: () => ipcRenderer.invoke('dechord-update:check'),
    download: () => ipcRenderer.invoke('dechord-update:download'),
    cancel: () => ipcRenderer.invoke('dechord-update:cancel'),
    install: () => ipcRenderer.invoke('dechord-update:install'),
    openRelease: () => ipcRenderer.invoke('dechord-update:open-release'),
    onChange: (callback: (snapshot: unknown) => void) => {
      const handler = (_event: unknown, value: unknown) => callback(value);
      ipcRenderer.on('dechord-update:event', handler);
      return () => ipcRenderer.removeListener('dechord-update:event', handler);
    },
  },
  windowControls: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
  },
  window: {
    state: () => ipcRenderer.invoke('dechord-window:state'),
    setFullScreen: (on: boolean) => ipcRenderer.invoke('dechord-window:set-fullscreen', on),
    onStateChange: (callback: (state: { maximized: boolean; fullscreen: boolean }) => void) => {
      const handler = (_event: unknown, value: { maximized: boolean; fullscreen: boolean }) => callback(value);
      ipcRenderer.on('dechord-desktop:window-state', handler);
      return () => ipcRenderer.removeListener('dechord-desktop:window-state', handler);
    },
  },
  openExternal: (url: string) => ipcRenderer.send('dechord-desktop:open-external', url),
  // Bit-Perfect (WASAPI Exclusive) is Windows-only: elsewhere the page sees no bridge and keeps shared output.
  exclusiveAudio: process.platform !== 'win32' ? undefined : {
    supported: () => ipcRenderer.invoke('dechord-exclusive:supported'),
    capabilities: () => ipcRenderer.invoke('dechord-exclusive:capabilities'),
    listDevices: () => ipcRenderer.invoke('dechord-exclusive:devices'),
    state: () => ipcRenderer.invoke('dechord-exclusive:state'),
    start: (options: unknown) => ipcRenderer.invoke('dechord-exclusive:start', options),
    pause: () => ipcRenderer.invoke('dechord-exclusive:pause'),
    resume: () => ipcRenderer.invoke('dechord-exclusive:resume'),
    seek: (sec: number) => ipcRenderer.invoke('dechord-exclusive:seek', sec),
    stop: () => ipcRenderer.invoke('dechord-exclusive:stop'),
    onStateChange: (callback: (state: unknown) => void) => {
      const handler = (_event: unknown, state: unknown) => callback(state);
      ipcRenderer.on('dechord-exclusive:state', handler);
      return () => ipcRenderer.removeListener('dechord-exclusive:state', handler);
    },
  },
});

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window || event.origin !== location.origin) return;
  if (!isBridgeRequest(event.data)) return;
  const request = event.data;
  ipcRenderer
    .invoke('dechord-bridge:call', request)
    .then((response: unknown) => {
      if (response) window.postMessage(response, location.origin);
    })
    .catch((error: unknown) => window.postMessage(errorResponse(request.id, 'internal', String(error)), location.origin));
});

ipcRenderer.on('dechord-bridge:event', (_event, payload: BridgeEvent) => {
  const message: BridgeEventMessage = { channel: BRIDGE_CHANNEL, direction: 'event', payload };
  window.postMessage(message, location.origin);
});
