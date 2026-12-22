const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('freeholdWindow', {
  isFullscreen: () => ipcRenderer.invoke('window:fullscreen', false),
  toggleFullscreen: () => ipcRenderer.invoke('window:fullscreen', true),
});

contextBridge.exposeInMainWorld('freeholdUpdates', {
  check: () => ipcRenderer.invoke('update:check'),
  download: () => ipcRenderer.invoke('update:download'),
  install: () => ipcRenderer.invoke('update:install'),
  open: () => ipcRenderer.invoke('update:open'),
  onProgress: fn => ipcRenderer.on('update:progress', (_, percent) => fn(percent)),
});
