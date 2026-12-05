function requireSpeechSender(event, mainWindow, origin) {
  if (!mainWindow || mainWindow.isDestroyed() || !origin ||
      event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error("Không có quyền nhận dạng giọng nói.");
  }
  let senderOrigin;
  try { senderOrigin = new URL(event.senderFrame.url).origin; } catch { /* Reject invalid or detached frames. */ }
  if (senderOrigin !== origin) throw new Error("Không có quyền nhận dạng giọng nói.");
}

function registerSpeechIpc({ ipcMain, runtime, preferences, getMainWindow, getOrigin }) {
  const authorize = (event) => requireSpeechSender(event, getMainWindow(), getOrigin());
  ipcMain.handle("desktop:speech-capabilities", (event) => {
    authorize(event);
    return runtime.capabilities();
  });
  ipcMain.handle("desktop:speech-transcribe", async (event, request) => {
    authorize(event);
    try { return { ok: true, ...await runtime.transcribe(request) }; }
    catch (error) {
      // Only the runtime's safe, known errors may cross into the renderer.
      const known = ["cancelled", "timeout", "unsupported-language", "no-speech", "engine-unavailable", "busy", "invalid-audio", "transcript-too-long"];
      return known.includes(error?.code)
        ? { ok: false, code: error.code, message: error.message }
        : { ok: false, code: "engine-unavailable", message: "Không mở được bộ nhận dạng giọng nói Windows. Đóng và mở lại ứng dụng để thử lại." };
    }
  });
  ipcMain.handle("desktop:speech-cancel", (event, id) => {
    authorize(event);
    if (typeof id === "string") runtime.cancel(id);
  });
  ipcMain.handle("desktop:conversation-preferences-get", (event, locale) => {
    authorize(event);
    return preferences.get(locale);
  });
  ipcMain.handle("desktop:conversation-preferences-set", (event, locale, value) => {
    authorize(event);
    return preferences.set(locale, value);
  });
}

module.exports = { registerSpeechIpc, requireSpeechSender };
