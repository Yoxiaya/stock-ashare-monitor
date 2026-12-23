import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopApi, ViewState } from '../shared/domain';

const desktop: DesktopApi = {
  getState: () => ipcRenderer.invoke('monitor:state'),
  run: (command) => ipcRenderer.invoke('monitor:command', command),
  onState: (listener) => {
    const receiver = (_event: Electron.IpcRendererEvent, state: ViewState) => listener(state);
    ipcRenderer.on('monitor:update', receiver);
    return () => ipcRenderer.removeListener('monitor:update', receiver);
  },
};
contextBridge.exposeInMainWorld('desktop', desktop);
