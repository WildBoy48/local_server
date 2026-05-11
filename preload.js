const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  startServer: () => ipcRenderer.invoke('start-server'),
  stopServer: () => ipcRenderer.invoke('stop-server'),

  onLog: (callback) =>
    ipcRenderer.on('server-log', (_event, value) => callback(value)),

  onIP: (callback) =>
    ipcRenderer.on('server-ip', (_event, value) => callback(value))
});