const { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, session, shell, utilityProcess } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { SettingsStore } = require("./settings.cjs");
const { CodexRuntime } = require("./codex-runtime.cjs");
const { DesktopWorkerClient } = require("./worker-client.cjs");
const { LocalApplication } = require("./local-application.cjs");
const { testDatabase } = require("./database.cjs");
const { SpeechRuntime } = require("./speech-runtime.cjs");
const { registerSpeechIpc } = require("./speech-ipc.cjs");
const { ConversationPreferencesStore } = require("./conversation-preferences.cjs");

let mainWindow, setupWindow, store, runtime, settingsTestRuntime, worker, localApplication, resourceRoot, speechRuntime, conversationPreferences;
let quitting = false;
let saving = false;
let preferencesClosing = false;
let preferencesClosed = false;
const setupUrl = pathToFileURL(path.join(__dirname, "setup.html")).href;

function matchesConfiguredOrigin(value) {
  try { return Boolean(localApplication?.connection) && new URL(value).origin === localApplication.connection.origin; }
  catch { return false; }
}

function stopSpeech() {
  speechRuntime?.cancelAll();
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send("desktop:speech-stop");
  }
}

function openExternal(value) {
  try { if (["http:", "https:"].includes(new URL(value).protocol)) void shell.openExternal(value); }
  catch { /* Invalid navigation has no external target. */ }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280, height: 860, minWidth: 900, minHeight: 640, show: false,
    title: "English AI Summary",
    webPreferences: { preload: path.join(__dirname, "speech-preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: "deny" }; });
  const guardNavigation = (event, url) => {
    if (!matchesConfiguredOrigin(url)) { event.preventDefault(); openExternal(url); }
  };
  mainWindow.webContents.on("will-navigate", guardNavigation);
  mainWindow.webContents.on("will-redirect", guardNavigation);
  mainWindow.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) speechRuntime.cancelAll();
  });
  mainWindow.webContents.on("render-process-gone", () => speechRuntime.cancelAll());
  mainWindow.on("closed", () => { worker.stop(); speechRuntime.cancelAll(); mainWindow = null; });
  worker.start();
  void mainWindow.loadURL(localApplication.connection.origin).catch(() => {
    if (!quitting) { openSetupWindow(); void dialog.showMessageBox({ type: "error", message: "Không mở được giao diện ứng dụng. Mở Settings để thử lại." }); }
  });
}

async function openApplication(settings) {
  worker.stop();
  stopSpeech();
  const connection = await localApplication.start(settings);
  await session.defaultSession.cookies.set({
    url: connection.origin, name: "auth_session", value: connection.sessionToken,
    httpOnly: true, secure: false, sameSite: "strict", path: "/",
  });
}

function openSetupWindow() {
  stopSpeech();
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
  registerSpeechIpc({ ipcMain, runtime: speechRuntime, preferences: conversationPreferences, getMainWindow: () => mainWindow,
    getOrigin: () => localApplication.connection?.origin });
  ipcMain.handle("desktop:get-settings", (event) => { requireSetupSender(event); return store.publicSettings(); });
  ipcMain.handle("desktop:save-settings", async (event, value) => {
    requireSetupSender(event);
    if (saving) throw new Error("Đang mở ứng dụng. Vui lòng chờ.");
    const candidate = store.candidate(value);
    const previous = store.current;
    let persisted = false;
    saving = true;
    try {
      await openApplication(candidate);
      await store.save(candidate);
      persisted = true;
      if (mainWindow && !mainWindow.isDestroyed()) {
        worker.start();
        await mainWindow.loadURL(localApplication.connection.origin);
      } else createMainWindow();
      if (setupWindow && !setupWindow.isDestroyed()) setupWindow.close();
      return store.publicSettings();
    } catch (error) {
      store.current = previous;
      if (persisted) {
        try { await store.persist(previous); }
        catch { error = new Error("Không khôi phục được thiết lập cũ. Kiểm tra quyền ghi dữ liệu và lưu lại Settings trước khi đóng ứng dụng."); }
      }
      if (mainWindow && previous.apiKey) {
        try {
          await openApplication(previous);
          worker.start();
          await mainWindow.loadURL(localApplication.connection.origin);
        } catch { localApplication.stop(); }
      } else localApplication.stop();
      throw error;
    } finally { saving = false; }
  });
  ipcMain.handle("desktop:test-settings", async (event, value) => {
    requireSetupSender(event);
    const candidate = store.candidate(value, { requireDatabase: false });
    if (settingsTestRuntime.active) throw new Error("Đang kiểm tra kết nối. Vui lòng chờ kết quả.");
    const result = JSON.parse(await settingsTestRuntime.generate(candidate, {
      prompt: 'Connection test: return {"ok":true}.',
      jsonSchema: { type: "object", properties: { ok: { type: "boolean", const: true } }, required: ["ok"], additionalProperties: false },
    }));
    if (result.ok !== true) throw new Error("Model chưa trả đúng định dạng yêu cầu.");
    return { ok: true, message: "Codex đi kèm đã kết nối thành công với model và trả JSON hợp lệ." };
  });
  ipcMain.handle("desktop:test-database", async (event, value) => {
    requireSetupSender(event);
    const settings = store.databaseCandidate(value);
    return testDatabase({ runtimeDirectory: path.join(resourceRoot, "database"), settings });
  });
}

function installMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "App", submenu: [
      { label: "Settings…", accelerator: "CmdOrCtrl+,", click: openSetupWindow },
      { label: "Mở thư mục dữ liệu", click: () => { void shell.openPath(app.getPath("userData")); } },
      { id: "codex-status", label: "Chờ khởi động Codex", enabled: false },
      { type: "separator" }, { role: "quit" },
    ] },
    { label: "View", submenu: [{ role: "reload" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, ...(!app.isPackaged ? [{ role: "toggleDevTools" }] : [])] },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { const window = setupWindow || mainWindow; if (window) { if (window.isMinimized()) window.restore(); window.focus(); } });
  app.whenReady().then(async () => {
    resourceRoot = app.isPackaged ? process.resourcesPath : path.join(__dirname, "build");
    store = new SettingsStore(app.getPath("userData"), safeStorage);
    speechRuntime = new SpeechRuntime();
    conversationPreferences = new ConversationPreferencesStore(app.getPath("userData"));
    localApplication = new LocalApplication({ utilityProcess, resourceRoot, userData: app.getPath("userData"),
      onExit: () => {
        worker?.stop();
        stopSpeech();
        if (!quitting) { openSetupWindow(); void dialog.showMessageBox({ type: "error", message: "Phần xử lý nội bộ đã dừng. Dữ liệu vẫn ở nơi lưu đã chọn; mở lại từ Settings." }); }
      },
    });
    runtime = new CodexRuntime({
      userData: app.getPath("userData"),
      binaryPath: path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, "build"), "codex", "bin", "codex.exe"),
    });
    // Settings probes must not compete with a lesson job already claimed from the server.
    settingsTestRuntime = new CodexRuntime({ userData: app.getPath("userData"), binaryPath: runtime.binaryPath });
    worker = new DesktopWorkerClient({ session: session.defaultSession, runtime, getSettings: () => ({
      ...store.current, serverUrl: localApplication.connection?.origin || "", accessToken: localApplication.connection?.accessToken,
    }),
      onStatus: (label) => { const item = Menu.getApplicationMenu()?.getMenuItemById("codex-status"); if (item) item.label = label; },
    });
    installMenu();
    installIpc();
    session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
      const requestHeaders = { ...details.requestHeaders };
      for (const key of Object.keys(requestHeaders)) if (["x-desktop-worker", "x-desktop-access"].includes(key.toLowerCase())) delete requestHeaders[key];
      if (mainWindow && details.webContentsId === mainWindow.webContents.id && matchesConfiguredOrigin(details.url)) {
        requestHeaders["x-desktop-worker"] = worker.token || "disconnected";
        requestHeaders["x-desktop-access"] = localApplication.connection.accessToken;
      } else if (matchesConfiguredOrigin(details.url) && Object.entries(details.requestHeaders).some(([key, value]) =>
        key.toLowerCase() === "x-desktop-access" && value === localApplication.connection.accessToken)) {
        // Internal worker requests have no renderer; retain their already supplied local credential.
        requestHeaders["x-desktop-access"] = localApplication.connection.accessToken;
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
    if (store.current.apiKey) {
      try { await openApplication(store.current); createMainWindow(); }
      catch (error) { openSetupWindow(); void dialog.showMessageBox({ type: "error", message: error.message }); }
    } else openSetupWindow();
  }).catch(() => { dialog.showErrorBox("English AI Summary", "Không khởi động được ứng dụng. Cài lại rồi thử lại."); app.quit(); });
}

app.on("before-quit", (event) => {
  quitting = true;
  stopSpeech(); worker?.stop(); runtime?.close(); settingsTestRuntime?.close(); speechRuntime?.close(); localApplication?.stop();
  if (conversationPreferences && !preferencesClosed) {
    event.preventDefault();
    if (!preferencesClosing) {
      preferencesClosing = true;
      void conversationPreferences.close().finally(() => { preferencesClosed = true; app.quit(); });
    }
  }
});
app.on("window-all-closed", () => app.quit());
