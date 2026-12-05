const { test } = require("node:test");
const assert = require("node:assert/strict");
const { registerSpeechIpc, requireSpeechSender } = require("../../desktop/speech-ipc.cjs");

function fixture() {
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
  let origin = "http://127.0.0.1:54321";
  registerSpeechIpc({ ipcMain: { handle: (name, handler) => handlers.set(name, handler) }, runtime,
    getMainWindow: () => mainWindow, getOrigin: () => origin });
  return { handlers, frame, mainWindow, event, calls, runtime, changeOrigin: (value) => { origin = value; } };
}

test("speech IPC only exposes capabilities, transcription and cancellation to the current main frame", async () => {
  const { handlers, event, calls } = fixture();
  assert.deepEqual([...handlers.keys()], ["desktop:speech-capabilities", "desktop:speech-transcribe", "desktop:speech-cancel"]);
  assert.deepEqual(await handlers.get("desktop:speech-capabilities")(event), { available: true, locales: ["en-US"] });
  const request = { id: "speech-fixture", locale: "en-US", pcm: new Uint8Array([1, 0]) };
  assert.deepEqual(await handlers.get("desktop:speech-transcribe")(event, request), { ok: true, text: "I learn English every day." });
  handlers.get("desktop:speech-cancel")(event, request.id);
  assert.deepEqual(calls, ["capabilities", request, request.id]);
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
