// Ponte segura entre a interface e o macOS (contextIsolation ativo)
const { contextBridge, ipcRenderer, webUtils } = require('electron');
let recCb = null;
ipcRenderer.on('rec-toggle', () => recCb?.());
contextBridge.exposeInMainWorld('nulls', {
  pathFor: file => { try { return webUtils.getPathForFile(file) || null; } catch { return null; } },
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  reveal: p => ipcRenderer.invoke('reveal', p),
  getSources: () => ipcRenderer.invoke('get-sources'),
  setCaptureSource: (id, audio) => ipcRenderer.invoke('set-capture-source', id, audio),
  onRecToggle: cb => { recCb = cb; },
  inputStart: () => ipcRenderer.invoke('input-start'),
  inputStop: sourceId => ipcRenderer.invoke('input-stop', sourceId),
  openPrompter: () => ipcRenderer.invoke('prompter-open'),
  closePrompter: () => ipcRenderer.invoke('prompter-close'),
});
