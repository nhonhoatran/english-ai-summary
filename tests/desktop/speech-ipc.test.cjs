const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { registerSpeechIpc, requireSpeechSender } = require("../../desktop/speech-ipc.cjs");
const { ConversationPreferencesStore } = require("../../desktop/conversation-preferences.cjs");

function fixture(preferenceStore) {
  const handlers = new Map();
  const frame = { url: "http://127.0.0.1:54321/lessons/local-fixture" };
  const mainWindow = { isDestroyed: () => false, webContents: { mainFrame: frame } };
  const event = { sender: mainWindow.webContents, senderFrame: frame };
  const calls = [];
  const runtime = {
    capabilities: () => { calls.push("capabilities"); return { available: true, locales: ["en-US"] }; },
    transcribe: async (request) => { calls.push(request); return { text: "I learn English every day." }; },
    cancel: (id) => calls.push(id),
  };
  const preferences = preferenceStore ?? {
    get: async (locale) => { calls.push(["preferences-get", locale]); return { rate: 0.85, voiceURI: "fixture-local-voice", responseMode: "fast" }; },
    set: async (locale, value) => { calls.push(["preferences-set", locale, value]); },
  };
  let origin = "http://127.0.0.1:54321";
  registerSpeechIpc({ ipcMain: { handle: (name, handler) => handlers.set(name, handler) }, runtime, preferences,
    getMainWindow: () => mainWindow, getOrigin: () => origin });
  return { handlers, frame, mainWindow, event, calls, runtime, changeOrigin: (value) => { origin = value; } };
}

test("speech IPC exposes only recognition and bounded conversation preferences to the current main frame", async () => {
  const { handlers, event, calls } = fixture();
  assert.deepEqual([...handlers.keys()], ["desktop:speech-capabilities", "desktop:speech-transcribe", "desktop:speech-cancel", "desktop:conversation-preferences-get", "desktop:conversation-preferences-set"]);
  assert.deepEqual(await handlers.get("desktop:speech-capabilities")(event), { available: true, locales: ["en-US"] });
  const request = { id: "speech-fixture", locale: "en-US", pcm: new Uint8Array([1, 0]) };
  assert.deepEqual(await handlers.get("desktop:speech-transcribe")(event, request), { ok: true, text: "I learn English every day." });
  handlers.get("desktop:speech-cancel")(event, request.id);
  const preferences = { rate: 0.85, voiceURI: "fixture-local-voice", responseMode: "fast" };
  assert.deepEqual(await handlers.get("desktop:conversation-preferences-get")(event, "en-US"), preferences);
  await handlers.get("desktop:conversation-preferences-set")(event, "en-US", preferences);
  assert.deepEqual(calls, ["capabilities", request, request.id, ["preferences-get", "en-US"], ["preferences-set", "en-US", preferences]]);
});

test("conversation preference IPC validates untrusted input before writing its owned file", async (t) => {
  const temporaryRoot = await fs.realpath(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(temporaryRoot, "desktop-preferences-ipc-test-"));
  t.after(async () => {
    const owned = path.resolve(directory);
    assert.equal(path.dirname(owned), temporaryRoot);
    assert.ok(path.basename(owned).startsWith("desktop-preferences-ipc-test-"));
    await fs.rm(owned, { recursive: true, force: true });
  });
  const { handlers, event } = fixture(new ConversationPreferencesStore(directory));
  const get = handlers.get("desktop:conversation-preferences-get");
  const set = handlers.get("desktop:conversation-preferences-set");
  assert.equal(await get(event, "en-US"), null);
  assert.throws(() => set(event, "../settings.json", {}), /không hợp lệ/);
  assert.throws(() => set(event, "en-US", { rate: Infinity, voiceURI: "", responseMode: "fast" }), /không hợp lệ/);
  assert.throws(() => set(event, "en-US", { rate: 1, voiceURI: "", responseMode: "fast", file: "settings.json" }), /không hợp lệ/);
  assert.deepEqual(await fs.readdir(directory), []);
  await set(event, "en-US", { rate: 0.65, voiceURI: "", responseMode: "balanced" });
  assert.deepEqual(await get(event, "en-US"), { rate: 0.65, voiceURI: "", responseMode: "balanced" });
  assert.deepEqual(await fs.readdir(directory), ["conversation-preferences.json"]);
});

test("speech IPC rejects Settings, other renderers, subframes, detached frames and previous origins", async () => {
  const { handlers, event, frame, mainWindow, calls, changeOrigin } = fixture();
  for (const untrusted of [
    { ...event, sender: { mainFrame: frame } },
    { ...event, senderFrame: { url: frame.url } },
    { ...event, senderFrame: null },
  ]) {
    for (const [name, handler] of handlers) {
      if (name === "desktop:speech-transcribe") await assert.rejects(handler(untrusted, {}), /Không có quyền/);
      else assert.throws(() => handler(untrusted), /Không có quyền/);
    }
  }
  for (const url of ["file:///setup.html", "https://outside.invalid/", "http://localhost:54321/", "http://127.0.0.1:54322/", "about:blank"]) {
    frame.url = url;
    assert.throws(() => requireSpeechSender(event, mainWindow, "http://127.0.0.1:54321"), /Không có quyền/);
  }
  frame.url = "http://127.0.0.1:54321/";
  changeOrigin("http://127.0.0.1:54322");
  assert.throws(() => handlers.get("desktop:speech-capabilities")(event), /Không có quyền/);
  assert.throws(() => requireSpeechSender(event, null, "http://127.0.0.1:54321"), /Không có quyền/);
  assert.throws(() => requireSpeechSender(event, { ...mainWindow, isDestroyed: () => true }, "http://127.0.0.1:54321"), /Không có quyền/);
  assert.deepEqual(calls, []);
});

test("speech IPC returns known safe errors and hides unexpected helper diagnostics", async () => {
  const { handlers, event, runtime } = fixture();
  runtime.transcribe = async () => { const error = new Error("Chưa nghe rõ câu trả lời."); error.code = "no-speech"; throw error; };
  assert.deepEqual(await handlers.get("desktop:speech-transcribe")(event, {}), { ok: false, code: "no-speech", message: "Chưa nghe rõ câu trả lời." });
  runtime.transcribe = async () => { throw new Error("private helper paths and diagnostics"); };
  const result = await handlers.get("desktop:speech-transcribe")(event, {});
  assert.equal(result.ok, false);
  assert.equal(result.code, "engine-unavailable");
  assert.doesNotMatch(result.message, /private|diagnostics/);
});
