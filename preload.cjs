// Puente seguro entre el renderer y el proceso principal.
const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

contextBridge.exposeInMainWorld('retro', {
  hubInfo: () => ipcRenderer.invoke('hub:info'),
  pickFiles: () => ipcRenderer.invoke('files:pick'),
  pickFolder: () => ipcRenderer.invoke('files:pickFolder'),
  resolvePaths: (paths) => ipcRenderer.invoke('files:resolve', paths),
  getZoom: () => webFrame.getZoomFactor(),
  setZoom: (f) => webFrame.setZoomFactor(f),
  toggleFullscreen: () => ipcRenderer.invoke('win:fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('win:isFullscreen'),
  setFullscreen: (on) => ipcRenderer.invoke('win:setFullscreen', on),
  nextDisplay: () => ipcRenderer.invoke('win:nextDisplay'),
  openExtensionFolder: () => ipcRenderer.invoke('ext:openFolder'),
  appVersion: () => ipcRenderer.invoke('app:version'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openRelease: (v) => ipcRenderer.invoke('update:openRelease', v),
  onUpdate: (cb) => ipcRenderer.on('update:status', (_e, st) => cb(st)),
  pathFor: (file) => {
    try { return webUtils.getPathForFile(file); } catch { return ''; }
  },
});
