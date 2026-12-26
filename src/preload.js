'use strict';
// The page can only ask for what main.js lists, nothing else.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kx', {
  do: (what, data) => ipcRenderer.invoke('do', what, data),
  on: (what, f) => ipcRenderer.on('tell', (_e, w, d) => w === what && f(d)),
});
