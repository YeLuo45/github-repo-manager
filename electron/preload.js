const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  // Window controls
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  
  // App info
  getPath: (name) => ipcRenderer.invoke('app:getPath', name),
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
  
  // Event listeners
  onTriggerPullAll: (callback) => ipcRenderer.on('trigger-pull-all', callback),
  onTriggerBuildAll: (callback) => ipcRenderer.on('trigger-build-all', callback),
  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel)
})
