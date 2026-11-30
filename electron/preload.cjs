const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('oficioUpdater', {
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  onStatus: (callback) => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('updater:status', listener)
    return () => ipcRenderer.removeListener('updater:status', listener)
  },
})
