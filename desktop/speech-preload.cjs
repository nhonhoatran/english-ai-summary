const { contextBridge, ipcRenderer } = require("electron");

ipcRenderer.on("desktop:speech-stop", () => {
  window.dispatchEvent(new Event("desktop-speech-stop"));
});

contextBridge.exposeInMainWorld("desktopSpeech", {
  capabilities: () => ipcRenderer.invoke("desktop:speech-capabilities"),
  transcribe: async (request) => {
    const result = await ipcRenderer.invoke("desktop:speech-transcribe", request);
    if (!result.ok) throw new Error(`SPEECH_${result.code}`);
    return { text: result.text };
  },
  cancel: (id) => ipcRenderer.invoke("desktop:speech-cancel", id),
});
