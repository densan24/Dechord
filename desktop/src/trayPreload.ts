import { contextBridge, ipcRenderer } from 'electron';

export type TrayPopupAction =
  | 'togglePlay'
  | 'previous'
  | 'next'
  | 'toggleShuffle'
  | 'cycleRepeat'
  | 'toggleMute'
  | 'toggleLike'
  | 'startRadio'
  | 'openArtist'
  | 'openSong'
  | 'show'
  | 'hide'
  | 'quit';

contextBridge.exposeInMainWorld('dechordTray', {
  getState: () => ipcRenderer.invoke('dechord-tray:get-state'),
  onState: (callback: (state: unknown) => void) => {
    const handler = (_event: unknown, state: unknown) => callback(state);
    ipcRenderer.on('dechord-tray:state', handler);
    return () => ipcRenderer.removeListener('dechord-tray:state', handler);
  },
  onReset: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('dechord-tray:reset', handler);
    return () => ipcRenderer.removeListener('dechord-tray:reset', handler);
  },
  getPlaylists: () => ipcRenderer.invoke('dechord-tray:get-playlists'),
  addToPlaylist: (playlistId: string) => ipcRenderer.invoke('dechord-tray:add-to-playlist', playlistId),
  sendAction: (action: TrayPopupAction) => ipcRenderer.send('dechord-tray:action', action),
  resize: (height: number) => ipcRenderer.send('dechord-tray:resize', height),
  dismiss: () => ipcRenderer.send('dechord-tray:dismiss'),
});
