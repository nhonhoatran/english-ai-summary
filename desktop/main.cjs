const { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, session, shell } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { SettingsStore } = require("./settings.cjs");
const { CodexRuntime } = require("./codex-runtime.cjs");
const { DesktopWorkerClient } = require("./worker-client.cjs");

let mainWindow, setupWindow, store, runtime, settingsTestRuntime, worker;
let quitting = false;
const setupUrl = pathToFileURL(path.join(__dirname, "setup.html")).href;

function matchesConfiguredOrigin(value) {
  try { return new URL(value).origin === new URL(store.current.serverUrl).origin; }
  catch { return false; }
}

function openExternal(value) {
  try { if (["http:", "https:"].includes(new URL(value).protocol)) void shell.openExternal(value); }
  catch { /* Invalid navigation has no external target. */ }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280, height: 860, minWidth: 900, minHeight: 640, show: false,
    title: "English AI Summary",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: "deny" }; });
  const guardNavigation = (event, url) => {
    if (!matchesConfiguredOrigin(url)) { event.preventDefault(); openExternal(url); }
  };
  mainWindow.webContents.on("will-navigate", guardNavigation);
  mainWindow.webContents.on("will-redirect", guardNavigation);
  mainWindow.on("closed", () => { worker.stop(); mainWindow = null; });
  worker.start();
  void mainWindow.loadURL(store.current.serverUrl).catch(() => {
    if (!quitting) { openSetupWindow(); void dialog.showMessageBox({ type: "error", message: "Không mở được website. Kiểm tra địa chỉ và kết nối mạng trong Settings." }); }
  });
}

function openSetupWindow() {
  if (setupWindow && !setupWindow.isDestroyed()) { setupWindow.focus(); return; }
  setupWindow = new BrowserWindow({
    width: 640, height: 880, minWidth: 480, minHeight: 640, show: false,
    title: "English AI Summary — Settings", parent: mainWindow || undefined, modal: Boolean(mainWindow),
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  setupWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  setupWindow.webContents.on("will-navigate", (event) => event.preventDefault());
  setupWindow.once("ready-to-show", () => setupWindow.show());
  setupWindow.on("closed", () => { setupWindow = null; if (!mainWindow) app.quit(); });
  void setupWindow.loadFile(path.join(__dirname, "setup.html"));
}

function requireSetupSender(event) {
  if (!setupWindow || event.sender !== setupWindow.webContents || event.senderFrame !== setupWindow.webContents.mainFrame || event.senderFrame.url !== setupUrl) throw new Error("Không có quyền thay đổi thiết lập.");
}

function installIpc() {
  ipcMain.handle("desktop:get-settings", (event) => { requireSetupSender(event); return store.publicSettings(); });
  ipcMain.handle("desktop:save-settings", async (event, value) => {
    requireSetupSender(event);
    const candidate = store.candidate(value);
    worker.stop();
    try { await store.save(candidate); }
    catch (error) { if (mainWindow) worker.start(); throw error; }
    if (mainWindow && !mainWindow.isDestroyed()) {
      worker.start();
      await mainWindow.loadURL(store.current.serverUrl);
    } else createMainWindow();
    if (setupWindow && !setupWindow.isDestroyed()) setupWindow.close();
    return store.publicSettings();
  });
  ipcMain.handle("desktop:test-settings", async (event, value) => {
    requireSetupSender(event);
    const candidate = store.candidate(value);
    if (settingsTestRuntime.active) throw new Error("Đang kiểm tra kết nối. Vui lòng chờ kết quả.");
    const result = JSON.parse(await settingsTestRuntime.generate(candidate, {
      prompt: 'Connection test: return {"ok":true}.',
      jsonSchema: { type: "object", properties: { ok: { type: "boolean", const: true } }, required: ["ok"], additionalProperties: false },
    }));
    if (result.ok !== true) throw new Error("Model chưa trả đúng định dạng yêu cầu.");
    return { ok: true, message: "Codex đi kèm đã kết nối thành công với model và trả JSON hợp lệ." };
  });
}

function installMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "App", submenu: [
      { label: "Settings…", accelerator: "CmdOrCtrl+,", click: openSetupWindow },
      { id: "codex-status", label: "Chờ kết nối Codex", enabled: false },
      { type: "separator" }, { role: "quit" },
    ] },
    { label: "View", submenu: [{ role: "reload" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, ...(!app.isPackaged ? [{ role: "toggleDevTools" }] : [])] },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { const window = setupWindow || mainWindow; if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.whenReady().then(async () => {
    store = new SettingsStore(app.getPath("userData"), safeStorage);
    runtime = new CodexRuntime({
      userData: app.getPath("userData"),
      binaryPath: path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, "build"), "codex", "bin", "codex.exe"),
    });
    // Settings probes must not compete with a lesson job already claimed from the server.
    settingsTestRuntime = new CodexRuntime({ userData: app.getPath("userData"), binaryPath: runtime.binaryPath });
    worker = new DesktopWorkerClient({ session: session.defaultSession, runtime, getSettings: () => store.current,
      onStatus: (label) => { const item = Menu.getApplicationMenu()?.getMenuItemById("codex-status"); if (item) item.label = label; },
    });
    installMenu();
    installIpc();
    session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
      const requestHeaders = { ...details.requestHeaders };
      for (const key of Object.keys(requestHeaders)) if (key.toLowerCase() === "x-desktop-worker") delete requestHeaders[key];
      if (mainWindow && details.webContentsId === mainWindow.webContents.id && matchesConfiguredOrigin(details.url)) {
        requestHeaders["x-desktop-worker"] = worker.token || "disconnected";
      }
      callback({ requestHeaders });
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => permission === "media" && matchesConfiguredOrigin(requestingOrigin));
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
      const wantsMicrophone = permission === "media" && details.mediaTypes?.includes("audio");
      if (!wantsMicrophone || webContents !== mainWindow?.webContents || !matchesConfiguredOrigin(details.requestingUrl || webContents.getURL())) { callback(false); return; }
      void dialog.showMessageBox(mainWindow, {
        type: "question", title: "Microphone access", message: "Cho phép ứng dụng dùng micro để luyện nói?",
        buttons: ["Cho phép", "Chặn"], defaultId: 1, cancelId: 1,
      }).then(({ response }) => callback(response === 0), () => callback(false));
    });
    try { await store.load(); }
    catch (error) { void dialog.showMessageBox({ type: "error", message: error.message }); }
    if (store.current.serverUrl && store.current.apiKey) createMainWindow();
    else openSetupWindow();
  }).catch(() => { dialog.showErrorBox("English AI Summary", "Không khởi động được ứng dụng. Cài lại rồi thử lại."); app.quit(); });
}

app.on("before-quit", () => { quitting = true; worker?.stop(); runtime?.close(); settingsTestRuntime?.close(); });
app.on("window-all-closed", () => app.quit());
