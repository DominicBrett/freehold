const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('freeholdWindow', {
  isFullscreen: () => ipcRenderer.invoke('window:fullscreen', false),
  toggleFullscreen: () => ipcRenderer.invoke('window:fullscreen', true),
});
