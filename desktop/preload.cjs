const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopSetup", {
  getSettings: () => ipcRenderer.invoke("desktop:get-settings"),
  saveSettings: (value) => ipcRenderer.invoke("desktop:save-settings", value),
  testSettings: (value) => ipcRenderer.invoke("desktop:test-settings", value),
  testDatabase: (value) => ipcRenderer.invoke("desktop:test-database", value),
});
