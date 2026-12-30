const { contextBridge, ipcRenderer } = require('electron');

const portArg = process.argv.find((arg) => arg.startsWith('--mx13-port='));
const API_PORT = portArg ? portArg.split('=')[1] : (process.env.MX13_PORT || '8013');

contextBridge.exposeInMainWorld('mx13Desktop', {
  isDesktop: true,
  readPreference: (key) => ipcRenderer.sendSync('mx13:read-preference',key),
  writePreference: (key,value) => ipcRenderer.send('mx13:write-preference',key,value),
  apiBase: `http://127.0.0.1:${API_PORT}`,
  selectFolder: () => ipcRenderer.invoke('mx13:select-folder'),
  selectMedia: () => ipcRenderer.invoke('mx13:select-media'),
  openDataFolder: () => ipcRenderer.invoke('mx13:open-data-folder'),
  notify: (title, body) => ipcRenderer.invoke('mx13:notify', { title, body }),
  getDesktopInfo: () => ipcRenderer.invoke('mx13:desktop-info'),
});
