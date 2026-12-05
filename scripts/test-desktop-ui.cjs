const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const desktopDirectory = path.resolve(__dirname, "../desktop");
const outputDirectory = path.resolve(__dirname, "../release/desktop");
const desktopRequire = createRequire(path.join(desktopDirectory, "package.json"));
const { _electron } = desktopRequire("playwright-core");
const packaged = process.argv.includes("--packaged");
const checkSpeech = process.argv.includes("--speech");
const fixtureKey = "desktop-ui-fixture-not-a-real-key";
const fixtureModel = "desktop-smoke-fixture-model";
const fixtureTitle = "Desktop persistence fixture";
const postgresFixtureSchema = "ui_fixture_desktop";

function postgresFixtureUrl() {
  if (!process.env.DESKTOP_TEST_POSTGRES_URL) return null;
  const url = new URL(process.env.DESKTOP_TEST_POSTGRES_URL);
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol));
  assert.equal(url.hostname, "127.0.0.1", "PostgreSQL UI smoke only accepts its isolated loopback fixture");
  assert.equal(url.port, "55439");
  assert.equal(url.pathname, "/desktop_fixture");
  assert.equal(url.username, "desktop_fixture");
  assert.ok(url.password);
  url.searchParams.set("schema", postgresFixtureSchema);
  return url.toString();
}

function sendAnswer(response, answer, sequence) {
  response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  const message = {
    type: "message", id: `fixture-message-${sequence}`, role: "assistant", status: "completed",
    content: [{ type: "output_text", text: JSON.stringify(answer), annotations: [] }],
  };
  for (const event of [
    { type: "response.output_item.done", output_index: 0, item: message },
    { type: "response.completed", response: { id: `fixture-response-${sequence}`, status: "completed", output: [message], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
  ]) response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  response.end();
}

async function createSpeechFixture(directory) {
  const script = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$stream = New-Object System.IO.MemoryStream
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voice.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet, [System.Speech.Synthesis.VoiceAge]::NotSet, 0, [System.Globalization.CultureInfo]::GetCultureInfo('en-US'))
  $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo (16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
  $voice.SetOutputToAudioStream($stream, $format)
  $voice.Speak('Hello my friend. I learn English every day.')
  [Console]::Out.Write([Convert]::ToBase64String($stream.ToArray()))
} finally { $voice.Dispose(); $stream.Dispose() }
`;
  const { stdout } = await promisify(execFile)(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), [
    "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64"),
  ], { windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024, encoding: "utf8" });
  const pcm = Buffer.concat([Buffer.alloc(32000), Buffer.from(stdout.trim(), "base64"), Buffer.alloc(32000)]);
  const header = Buffer.alloc(44);
  header.write("RIFF"); header.writeUInt32LE(pcm.length + 36, 4); header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24); header.writeUInt32LE(32000, 28); header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(pcm.length, 40);
  const filename = path.join(directory, "fake-microphone.wav");
  await fs.writeFile(filename, Buffer.concat([header, pcm]));
  return { filename, durationMs: pcm.length / 32 };
}

async function waitUntil(check, message, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

async function assertPortClosed(origin) {
  await waitUntil(async () => {
    try { await fetch(origin, { signal: AbortSignal.timeout(500) }); return false; }
    catch (error) { return error.cause?.code === "ECONNREFUSED"; }
  }, "The local backend must stop when Electron closes", 15000);
}

async function openSqlite(userData, databaseDirectory) {
  const { createDatabase, localDatabaseUrl } = require(path.join(desktopDirectory, "database.cjs"));
  return createDatabase({ runtimeDirectory: databaseDirectory, storageMode: "local", databaseUrl: localDatabaseUrl(path.join(userData, "data", "lessons.db")) });
}

function openPostgres(databaseDirectory, databaseUrl) {
  const { createDatabase } = require(path.join(desktopDirectory, "database.cjs"));
  return createDatabase({ runtimeDirectory: databaseDirectory, storageMode: "postgres", databaseUrl });
}

async function seedLesson(userData, databaseDirectory, { databaseUrl, title = fixtureTitle } = {}) {
  const db = databaseUrl ? openPostgres(databaseDirectory, databaseUrl) : await openSqlite(userData, databaseDirectory);
  try {
    const user = await db.user.findUniqueOrThrow({ where: { phone: "desktop-personal" } });
    return await db.lesson.create({
      data: {
        userId: user.id, title, description: "A lesson stored in the desktop database.",
        summary: "This lesson remains available when the app restarts.", grammarTheme: "Present simple",
        videoId: "dQw4w9WgXcQ", videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        transcriptSource: "youtube-captions", status: "READY", targetLanguage: "english",
        segments: { create: [{ orderIndex: 0, startSeconds: 0, speaker: "A", text: "Hello, I learn every day." }] },
        dialogueLines: { create: [{ orderIndex: 1, speaker: "A", text: "Hello! How are you?" }] },
        grammarPoints: { create: [{ orderIndex: 1, explanation: "Use the present simple for habits.", examples: ["I learn every day.", "She reads books.", "We study together.", "They practise English."] }] },
        quizQuestions: { create: [{ orderIndex: 1, prompt: "I _______ every day.", options: ["learn", "learns", "learning"], correctIndex: 0 }] },
        vocabItems: { create: [{ orderIndex: 1, term: "hello", meaning: "xin chào", example: "Hello, my friend.", ipa: "/həˈləʊ/" }] },
        writingPrompts: { create: [{ orderIndex: 1, viMeaning: "Tôi học mỗi ngày.", enAnswer: "I learn every day." }] },
      },
      include: { writingPrompts: true, vocabItems: true },
    });
  } finally { await db.$disconnect(); }
}

async function installPlaybackFixture(page) {
  await page.waitForFunction(() => window.speechSynthesis?.getVoices().filter((voice) => voice.localService && /^en(?:-|_)/i.test(voice.lang)).length >= 2);
  return page.evaluate(() => {
    const synthesis = window.speechSynthesis;
    const localVoices = synthesis.getVoices().filter((voice) => voice.localService && /^en(?:-|_)/i.test(voice.lang));
    const pending = [];
    const fixture = {
      calls: [], cancelCount: 0, autoFinish: false, current: null,
      finish(index) {
        const item = pending[index];
        if (!item) throw new Error("Unknown playback fixture utterance");
        if (fixture.current === item.utterance) fixture.current = null;
        item.onend?.({ utterance: item.utterance });
      },
    };
    synthesis.cancel();
    Object.defineProperty(synthesis, "speak", { configurable: true, value: (utterance) => {
      const index = fixture.calls.length;
      pending.push({ utterance, onend: utterance.onend, onerror: utterance.onerror });
      fixture.calls.push({ text: utterance.text, lang: utterance.lang, rate: utterance.rate,
        voiceURI: utterance.voice?.voiceURI, localService: utterance.voice?.localService });
      fixture.current = utterance;
      if (fixture.autoFinish) queueMicrotask(() => fixture.finish(index));
    } });
    Object.defineProperty(synthesis, "cancel", { configurable: true, value: () => {
      fixture.cancelCount++;
      fixture.current = null;
    } });
    window.__conversationPlayback = fixture;
    return localVoices.map(({ voiceURI, lang, name }) => ({ voiceURI, lang, name }));
  });
}

async function smoke() {
  const postgresUrl = postgresFixtureUrl();
  const temporaryRoot = await fs.realpath(os.tmpdir());
  const temporaryDirectory = await fs.mkdtemp(path.join(temporaryRoot, "english-summary-ui-smoke-"));
  const userData = path.join(temporaryDirectory, "profile");
  const speechFixture = checkSpeech ? await createSpeechFixture(temporaryDirectory) : null;
  const executablePath = packaged
    ? path.join(outputDirectory, "win-unpacked", "English AI Summary.exe")
    : desktopRequire("electron");
  const databaseDirectory = packaged
    ? path.join(outputDirectory, "win-unpacked", "resources", "database")
    : path.join(desktopDirectory, "build", "database");
  let application;
  let previousOriginGuard;
  let savedConversationPreferences;
  let conversationOrigin;
  let providerCalls = 0;
  let providerFailure;
  const providerKinds = [];
  const providerVoiceEfforts = [];
  const server = http.createServer(async (request, response) => {
    try {
      assert.equal(request.method, "POST");
      assert.equal(request.url, "/v1/responses");
      assert.equal(request.headers.authorization, `Bearer ${fixtureKey}`);
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      assert.equal(body.model, fixtureModel);
      assert.deepEqual(body.tools ?? [], []);
      const properties = body.text?.format?.schema?.properties || {};
      providerCalls++;
      let answer;
      if (properties.ok) {
        assert.equal(JSON.stringify(body).includes("You are a language-learning conversation assistant."), false);
        providerKinds.push("probe");
        answer = { ok: true };
      } else if (properties.isCorrect) {
        assert.equal(JSON.stringify(body).includes("You are a language-learning conversation assistant."), false);
        providerKinds.push("writing");
        answer = { isCorrect: true, score: 100, feedback: "Desktop grading fixture", suggestion: null };
      } else if (properties.reply) {
        assert.ok(JSON.stringify(body).includes("You are a language-learning conversation assistant."), "Conversation jobs must use their own compact native instructions");
        assert.ok(["low", "medium", "high"].includes(body.reasoning?.effort));
        providerVoiceEfforts.push(body.reasoning.effort);
        providerKinds.push("voice");
        const finish = JSON.stringify(body.input).includes("Action: finish.");
        answer = {
          reply: finish ? "" : "Hello! What do you learn every day?",
          feedback: "", correction: "", hint: finish ? "" : "I learn English every day.",
          summary: finish ? "Bạn đã luyện hội thoại bằng dữ liệu bài học trên máy." : "",
        };
      } else throw new Error("Unexpected native CLI JSON schema");
      sendAnswer(response, answer, providerCalls);
    } catch (error) {
      providerFailure = error;
      response.writeHead(500);
      response.end("Fixture validation failed");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const providerOrigin = `http://127.0.0.1:${server.address().port}`;
  const args = packaged ? [`--user-data-dir=${userData}`] : [path.join(temporaryDirectory, "bootstrap.cjs")];
  if (!packaged) {
    await fs.writeFile(args[0], `const {app}=require("electron");app.setPath("userData",${JSON.stringify(userData)});require(${JSON.stringify(path.join(desktopDirectory, "main.cjs"))});`);
  }
  const launch = async () => {
    const app = await _electron.launch({
      executablePath, args: [...args, ...(speechFixture ? ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${speechFixture.filename}%noloop`, "--mute-audio"] : [])], timeout: 30000,
      env: { ...process.env, DATABASE_URL: "postgresql://unused:unused@127.0.0.1:1/not_the_desktop_database" },
    });
    try {
      if (packaged) assert.equal(await app.evaluate(({ app: runtimeApp }) => runtimeApp.getVersion()), desktopRequire("./package.json").version);
      if (speechFixture) await app.evaluate(({ dialog }) => {
        const original = dialog.showMessageBox;
        dialog.showMessageBox = (...values) => values.some((value) => value?.title === "Microphone access")
          ? Promise.resolve({ response: 0, checkboxChecked: false }) : original(...values);
      });
      app.context().setDefaultTimeout(20000);
      await app.context().route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (["file:", "data:"].includes(url.protocol) || url.hostname === "127.0.0.1") return route.continue();
        return route.abort("internetdisconnected");
      });
      return app;
    } catch (error) { await app.close().catch(() => {}); throw error; }
  };
  const homeWindow = async (storageMode = "local") => {
    const page = await waitUntil(async () => {
      const local = application.windows().find((window) => /^http:\/\/127\.0\.0\.1:\d+/.test(window.url()));
      if (local) return local;
      const settings = application.windows().find((window) => window.url().endsWith("setup.html"));
      let error = null;
      if (settings && !settings.isClosed()) {
        try { error = await settings.evaluate(() => document.querySelector("#form-message.error")?.textContent); }
        catch (failure) { if (!settings.isClosed()) throw failure; }
      }
      if (error) throw new Error(`Opening the standalone app failed: ${error}`);
      return null;
    }, "Saving Settings must open the bundled local application", 90000);
    await page.getByRole("heading", { name: "Góc học của bạn" }).waitFor();
    assert.equal(new URL(page.url()).hostname, "127.0.0.1");
    assert.equal(await page.locator("#server-url").count(), 0);
    assert.equal(await page.getByRole("button", { name: /đăng xuất/i }).count(), 0);
    assert.equal(await page.getByText(/Tạo Lớp Học Trực Tuyến|SĐT:/).count(), 0);
    assert.equal(await page.evaluate(() => typeof window.desktopSetup), "undefined");
    assert.equal(await page.evaluate(() => typeof window.desktopSpeech?.transcribe), "function");
    assert.equal(await page.evaluate(() => typeof window.desktopConversationPreferences?.get), "function");
    assert.equal(await page.evaluate(() => typeof window.desktopConversationPreferences?.set), "function");
    assert.equal(await page.evaluate(() => document.cookie.includes("auth_session")), false);
    await page.getByText(`Nơi lưu: ${storageMode === "postgres" ? "PostgreSQL" : "Trên máy này"}`, { exact: true }).waitFor();
    return page;
  };
  const openSettings = async () => {
    await application.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items[0].click());
    const page = await waitUntil(async () => application.windows().find((window) => window.url().endsWith("setup.html")), "Settings menu must open the settings window");
    await page.waitForFunction(() => document.querySelector("#settings-fields")?.disabled === false);
    return page;
  };
  const saveSettings = async (page) => {
    await Promise.all([page.waitForEvent("close"), page.locator("#connect-button").click()]);
  };
  const closeApplication = async () => {
    const origins = application.windows().map((window) => window.url()).filter((url) => url.startsWith("http://127.0.0.1:")).map((url) => new URL(url).origin);
    await application.close();
    application = null;
    for (const origin of new Set(origins)) await assertPortClosed(origin);
  };

  try {
    await fs.mkdir(outputDirectory, { recursive: true });
    application = await launch();
    assert.equal(path.resolve(await application.evaluate(({ app }) => app.getPath("userData"))), path.resolve(userData));
    const settingsPage = await application.firstWindow();
    await settingsPage.waitForFunction(() => document.querySelector("#settings-fields")?.disabled === false);
    assert.equal(await settingsPage.evaluate(() => typeof window.desktopConversationPreferences), "undefined");
    assert.equal(await settingsPage.locator("#server-url").count(), 0);
    assert.equal(await settingsPage.locator("#storage-mode").inputValue(), "local");
    assert.equal(await settingsPage.locator("#database-url").isVisible(), false);
    assert.equal(await settingsPage.locator("#api-key").inputValue(), "");
    assert.equal(await application.evaluate(({ safeStorage }) => safeStorage.isEncryptionAvailable() && safeStorage.decryptString(safeStorage.encryptString("fixture")) === "fixture"), true);
    await settingsPage.locator("#base-url").fill(`${providerOrigin}/v1`);
    await settingsPage.locator("#model").fill(fixtureModel);
    await settingsPage.locator("#api-key").fill(fixtureKey);
    await settingsPage.locator("#test-button").click();
    await settingsPage.locator("#form-message.success").waitFor();
    assert.equal(providerCalls, 1);
    await settingsPage.screenshot({ path: path.join(outputDirectory, "settings-verified.png"), fullPage: true });
    await settingsPage.locator("#storage-mode").selectOption("postgres");
    await settingsPage.locator("#database-url").fill("postgresql://fixture:desktop_probe_private_password@127.0.0.1:1/unavailable?connect_timeout=1");
    await settingsPage.locator("#test-database-button").click();
    await settingsPage.locator("#form-message.error").waitFor();
    const databaseError = await settingsPage.locator("#form-message.error").textContent();
    assert.match(databaseError, /PostgreSQL/);
    assert.equal(databaseError.includes("desktop_probe_private_password"), false);
    assert.equal((await settingsPage.evaluate(() => window.desktopSetup.getSettings())).storageMode, "local");
    await settingsPage.locator("#storage-mode").selectOption("local");
    await assert.rejects(fs.access(path.join(userData, "data", "lessons.db")), { code: "ENOENT" });
    await saveSettings(settingsPage);
    let home = await homeWindow();
    const firstOrigin = new URL(home.url()).origin;
    assert.equal((await fetch(firstOrigin, { redirect: "manual" })).status, 403);
    assert.equal((await fetch(`${firstOrigin}/api/points/today`, { redirect: "manual" })).status, 403);
    const forbiddenRoute = `${firstOrigin}/api/points/today?origin-fixture=1`;
    const headerCapture = application.evaluate(({ session }, url) => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { session.defaultSession.webRequest.onSendHeaders(null); reject(new Error("Local request header capture timed out")); }, 10000);
      session.defaultSession.webRequest.onSendHeaders({ urls: [url] }, ({ requestHeaders }) => {
        clearTimeout(timeout);
        session.defaultSession.webRequest.onSendHeaders(null);
        resolve(Object.entries(requestHeaders).find(([key]) => key.toLowerCase() === "x-desktop-access")?.[1]);
      });
    }), forbiddenRoute);
    assert.equal(await home.evaluate(async (url) => (await fetch(url)).status, forbiddenRoute), 200);
    const localAccessHeader = await headerCapture;
    assert.equal(typeof localAccessHeader, "string");
    assert.equal((await fetch(forbiddenRoute, { redirect: "manual", headers: { "x-desktop-access": localAccessHeader, origin: firstOrigin } })).status, 307);
    assert.equal((await fetch(forbiddenRoute, { redirect: "manual", headers: { "x-desktop-access": localAccessHeader, origin: "https://outside.invalid" } })).status, 403);
    const forbiddenFeatures = await home.evaluate(async () => Promise.all(["/login", "/api/login", "/api/logout", "/classroom/example"].map(async (url) => (await fetch(url, { redirect: "manual" })).status)));
    assert.deepEqual(forbiddenFeatures, [404, 404, 404, 404]);
    const diskSettings = JSON.parse(await fs.readFile(path.join(userData, "settings.json"), "utf8"));
    assert.equal(diskSettings.storageMode, "local");
    assert.equal(Object.hasOwn(diskSettings, "serverUrl"), false);
    assert.equal(Object.hasOwn(diskSettings, "databaseUrl"), false);
    assert.equal(JSON.stringify(diskSettings).includes(fixtureKey), false);
    assert.ok(diskSettings.encryptedCredentials);
    await closeApplication();

    const lesson = await seedLesson(userData, databaseDirectory);
    application = await launch();
    home = await homeWindow();
    await home.getByText(fixtureTitle, { exact: true }).waitFor();
    await home.screenshot({ path: path.join(outputDirectory, "standalone-verified.png"), fullPage: true });
    await home.goto(`${new URL(home.url()).origin}/lessons/${lesson.id}`);
    await home.getByRole("heading", { name: fixtureTitle, exact: true }).waitFor();
    assert.equal(await home.getByRole("button", { name: /tạo.*lớp/i }).count(), 0);
    await home.getByRole("tab", { name: "Ngữ pháp (Grammar)", exact: true }).click();
    await home.getByText("Use the present simple for habits.", { exact: true }).waitFor();
    await home.getByText("She reads books.", { exact: true }).waitFor();
    await home.getByRole("tab", { name: "Trắc nghiệm (Quiz)", exact: true }).click();
    await home.getByRole("radio", { name: /learns/ }).waitFor();
    await home.getByRole("tab", { name: "Từ vựng (Vocab)", exact: true }).click();
    await home.getByRole("button", { name: "Lưu vào Deck", exact: true }).click();
    await home.getByRole("button", { name: "Đã lưu Deck", exact: true }).waitFor();
    await application.evaluate(({ session }) => {
      globalThis.desktopWorkerProbe = [];
      session.defaultSession.webRequest.onSendHeaders({ urls: ["http://127.0.0.1:*/api/desktop-worker*"] }, (details) => {
        const headers = Object.fromEntries(Object.entries(details.requestHeaders).map(([key, value]) => [key.toLowerCase(), value]));
        globalThis.desktopWorkerProbe.push({ method: details.method, hasCookie: Boolean(headers.cookie), hasAccess: Boolean(headers["x-desktop-access"]), origin: headers.origin });
      });
      session.defaultSession.webRequest.onCompleted({ urls: ["http://127.0.0.1:*/api/desktop-worker*"] }, (details) => {
        globalThis.desktopWorkerProbe.push({ method: details.method, status: details.statusCode });
      });
    });
    try {
      await waitUntil(async () => (await application.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("codex-status").label)) === "Codex sẵn sàng", "Bundled Codex must connect to the local backend");
    } catch (error) {
      console.error("Worker probe:", JSON.stringify(await application.evaluate(({ Menu }) => ({ status: Menu.getApplicationMenu().getMenuItemById("codex-status").label, requests: globalThis.desktopWorkerProbe }))));
      console.error("Renderer register probe:", JSON.stringify(await home.evaluate(async () => {
        const response = await fetch("/api/desktop-worker", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "register", timeoutMs: 120000 }) });
        const body = await response.text();
        let error;
        try { error = JSON.parse(body).error; } catch { error = body ? "Non-JSON error" : "Empty response"; }
        return { status: response.status, error };
      })));
      throw error;
    } finally {
      await application.evaluate(({ session }) => { session.defaultSession.webRequest.onSendHeaders(null); session.defaultSession.webRequest.onCompleted(null); delete globalThis.desktopWorkerProbe; });
    }
    const writing = await home.evaluate(async (promptId) => {
      const response = await fetch("/api/check-writing", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(30000), body: JSON.stringify({ promptId, userAnswer: "I learn every day." }) });
      return { status: response.status, body: await response.json() };
    }, lesson.writingPrompts[0].id);
    assert.equal(writing.status, 200, JSON.stringify(writing.body));
    assert.equal(writing.body.score, 100);
    const voiceStart = await home.evaluate(async (lessonId) => {
      const response = await fetch("/api/voice-conversation", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(30000), body: JSON.stringify({ lessonId, action: "start", level: "beginner", turns: 5, messages: [] }) });
      return { status: response.status, body: await response.json() };
    }, lesson.id);
    assert.equal(voiceStart.status, 200, JSON.stringify(voiceStart.body));
    assert.ok(voiceStart.body.reply);
    const voiceFinish = await home.evaluate(async ({ lessonId, opener }) => {
      const response = await fetch("/api/voice-conversation", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(30000), body: JSON.stringify({ lessonId, action: "finish", level: "beginner", turns: 5, responseMode: "detailed", messages: [{ role: "assistant", text: opener }, { role: "user", text: "I learn English every day." }] }) });
      return { status: response.status, body: await response.json() };
    }, { lessonId: lesson.id, opener: voiceStart.body.reply });
    assert.equal(voiceFinish.status, 200, JSON.stringify(voiceFinish.body));
    assert.ok(voiceFinish.body.summary);
    if (speechFixture) {
      const caps = await home.evaluate(() => window.desktopSpeech.capabilities());
      assert.equal(caps.available, true);
      assert.ok(caps.locales.includes("en-US"));
      const localVoices = await installPlaybackFixture(home);
      await home.evaluate(() => {
        const failBrowserSpeech = class { constructor() { throw new Error("Desktop must not call Web Speech recognition"); } };
        Object.defineProperty(window, "SpeechRecognition", { value: failBrowserSpeech, configurable: true });
        Object.defineProperty(window, "webkitSpeechRecognition", { value: failBrowserSpeech, configurable: true });
        window.__speechFixtureTracks = [];
        const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (constraints) => {
          const stream = await original(constraints);
          window.__speechFixtureTracks.push(...stream.getTracks());
          return stream;
        };
      });
      await home.getByRole("tab", { name: "Luyện nói (Voice)", exact: true }).click();
      conversationOrigin = new URL(home.url()).origin;
      const rate = home.getByRole("combobox", { name: "Tốc độ đọc", exact: true });
      const voice = home.getByRole("combobox", { name: "Giọng đọc", exact: true });
      const responseMode = home.getByRole("combobox", { name: "Phản hồi AI", exact: true });
      const preview = home.getByRole("button", { name: "Nghe thử giọng", exact: true });
      const stopReading = home.getByRole("button", { name: "Dừng đọc", exact: true });
      await rate.selectOption("0.65");
      await voice.selectOption(localVoices[0].voiceURI);
      await preview.click();
      await stopReading.waitFor();
      await waitUntil(async () => home.evaluate(() => window.__conversationPlayback.calls.length === 1), "Preview must create one local utterance");
      const firstPlayback = await home.evaluate(() => window.__conversationPlayback.calls[0]);
      assert.equal(firstPlayback.voiceURI, localVoices[0].voiceURI);
      assert.equal(firstPlayback.lang, localVoices[0].lang);
      assert.equal(firstPlayback.localService, true);
      assert.ok(Math.abs(firstPlayback.rate - 0.65) < 1e-6, "The utterance must retain the selected rate within native float precision");
      assert.ok(firstPlayback.text.trim());
      await voice.selectOption(localVoices[1].voiceURI);
      await waitUntil(async () => home.evaluate(() => window.__conversationPlayback.calls.length === 2), "Changing voice while reading must replay exactly once");
      await rate.selectOption("1.3");
      await waitUntil(async () => home.evaluate(() => window.__conversationPlayback.calls.length === 3), "Changing rate while reading must replay exactly once");
      await home.evaluate(() => window.__conversationPlayback.finish(0));
      await stopReading.waitFor();
      const lastPlayback = await home.evaluate(() => window.__conversationPlayback.calls.at(-1));
      assert.equal(lastPlayback.voiceURI, localVoices[1].voiceURI);
      assert.equal(lastPlayback.lang, localVoices[1].lang);
      assert.ok(Math.abs(lastPlayback.rate - 1.3) < 1e-6, "The replay must use the updated rate within native float precision");
      assert.equal(lastPlayback.text, firstPlayback.text);
      assert.ok(await home.evaluate(() => window.__conversationPlayback.cancelCount >= 2));
      await home.evaluate(() => {
        const playback = window.__conversationPlayback;
        playback.finish(playback.calls.length - 1);
        playback.autoFinish = true;
      });
      await stopReading.waitFor({ state: "hidden" });
      assert.equal(await home.evaluate(() => window.__conversationPlayback.calls.length), 3);
      await responseMode.selectOption("balanced");
      await home.getByRole("button", { name: "Bắt đầu hội thoại", exact: true }).click();
      await waitUntil(async () => providerVoiceEfforts.length >= 3, "The UI response mode must reach the native provider");
      assert.equal(providerVoiceEfforts[2], "medium");
      if (await stopReading.count()) await stopReading.click();
      const microphone = home.getByRole("button", { name: "Bấm để nói", exact: true });
      await responseMode.selectOption("fast");
      await microphone.click();
      await home.getByRole("button", { name: "Dừng mic để kiểm tra câu", exact: true }).waitFor();
      await new Promise((resolve) => setTimeout(resolve, speechFixture.durationMs + 800));
      await home.getByRole("button", { name: "Dừng mic để kiểm tra câu", exact: true }).click();
      const draft = home.getByRole("textbox", { name: "Câu trả lời của bạn — có thể sửa trước khi gửi", exact: true });
      await waitUntil(async () => /learn(?:ed)?\s+english/i.test(await draft.inputValue()), "Fake microphone audio must become recognized text through the native Windows engine", 30000);
      assert.equal(await home.evaluate(() => window.__speechFixtureTracks.every((track) => track.readyState === "ended")), true);
      const transcript = await draft.inputValue();
      await home.screenshot({ path: path.join(outputDirectory, "speech-verified.png"), fullPage: true });
      await home.getByRole("button", { name: "Gửi câu trả lời", exact: true }).click();
      await waitUntil(async () => (await draft.inputValue()) === "", "The recognized answer must be submitted to the local conversation backend");
      assert.ok(await home.getByText(transcript, { exact: true }).count());
      if (await stopReading.count()) await stopReading.click();
      await draft.fill("Keep this draft");
      await microphone.click();
      await home.getByRole("button", { name: "Dừng mic để kiểm tra câu", exact: true }).waitFor();
      await home.getByRole("tab", { name: "Ngữ pháp (Grammar)", exact: true }).click();
      await waitUntil(async () => home.evaluate(() => window.__speechFixtureTracks.every((track) => track.readyState === "ended")), "Switching lesson tabs must stop every microphone track");
      await home.getByRole("tab", { name: "Luyện nói (Voice)", exact: true }).click();
      assert.equal(await draft.inputValue(), "Keep this draft");
      assert.equal(await microphone.isEnabled(), true);
      await microphone.click();
      await home.getByRole("button", { name: "Dừng mic để kiểm tra câu", exact: true }).waitFor();
      const speechSettings = await openSettings();
      await waitUntil(async () => home.evaluate(() => window.__speechFixtureTracks.every((track) => track.readyState === "ended")), "Opening Settings must release the microphone before restarting the local runtime", 5000);
      await speechSettings.close();
      assert.equal(await draft.inputValue(), "Keep this draft");
      await waitUntil(async () => microphone.isEnabled(), "The microphone must be reusable after closing Settings");
      await rate.selectOption("0.75");
      await responseMode.selectOption("detailed");
      savedConversationPreferences = { rate: 0.75, voiceURI: localVoices[1].voiceURI, responseMode: "detailed" };
      await waitUntil(async () => {
        const saved = await home.evaluate(() => window.desktopConversationPreferences.get("en-US"));
        return JSON.stringify(saved) === JSON.stringify(savedConversationPreferences);
      }, "Conversation choices must reach their persistent native store before app exit");
      await home.getByText("Đã lưu lựa chọn trên máy.", { exact: true }).waitFor();
      assert.deepEqual(providerVoiceEfforts, ["low", "high", "medium", "low"]);
      console.log(`PASS conversation controls: ${localVoices.length} installed local English voices, preview uses selected voice/rate, mid-read changes replay once, stale callbacks ignored; native effort modes low/high/medium/low and tools remain empty. No synthesized audio was played.`);
      console.log(`PASS native microphone pipeline: fake capture → AudioWorklet PCM → Windows dictation → editable draft → conversation reply; tab and Settings cancellation release all audio tracks. Transcript: ${transcript}`);
    }
    await closeApplication();

    const db = await openSqlite(userData, databaseDirectory);
    try {
      assert.equal(await db.flashcard.count({ where: { vocabItemId: lesson.vocabItems[0].id } }), 1);
      const attempt = await db.practiceAttempt.findFirstOrThrow({ where: { promptId: lesson.writingPrompts[0].id } });
      assert.equal(attempt.score, 100);
      assert.equal(attempt.answer, "I learn every day.");
    } finally { await db.$disconnect(); }
    if (savedConversationPreferences) {
      previousOriginGuard = http.createServer((_request, response) => { response.writeHead(410); response.end(); });
      await new Promise((resolve, reject) => {
        previousOriginGuard.once("error", reject);
        previousOriginGuard.listen(Number(new URL(conversationOrigin).port), "127.0.0.1", resolve);
      });
    }
    application = await launch();
    home = await homeWindow();
    await home.getByText(fixtureTitle, { exact: true }).waitFor();
    if (savedConversationPreferences) {
      assert.notEqual(new URL(home.url()).origin, conversationOrigin, "The restart fixture must exercise a different loopback origin");
      assert.deepEqual(await home.evaluate(() => window.desktopConversationPreferences.get("en-US")), savedConversationPreferences);
      await application.evaluate(({ app }, { developmentModule, packagedBuild }) => {
        const modulePath = packagedBuild
          ? process.getBuiltinModule("node:path").join(app.getAppPath(), "conversation-preferences.cjs") : developmentModule;
        const nativeRequire = process.getBuiltinModule("node:module").createRequire(modulePath);
        const { ConversationPreferencesStore } = nativeRequire(modulePath);
        const original = ConversationPreferencesStore.prototype.get;
        let release;
        const gate = new Promise((resolve) => { release = resolve; });
        const fixture = { reads: 0, release() { ConversationPreferencesStore.prototype.get = original; release(); } };
        globalThis.conversationPreferenceReadFixture = fixture;
        ConversationPreferencesStore.prototype.get = function (locale) {
          const read = original.call(this, locale);
          if (locale.toLowerCase() !== "en-us") return read;
          fixture.reads++;
          return Promise.all([read, gate]).then(([value]) => value);
        };
      }, { developmentModule: path.join(desktopDirectory, "conversation-preferences.cjs"), packagedBuild: packaged });
      await home.goto(`${new URL(home.url()).origin}/lessons/${lesson.id}`);
      await installPlaybackFixture(home);
      await home.evaluate(() => { window.__conversationPlayback.autoFinish = true; });
      await home.getByRole("tab", { name: "Luyện nói (Voice)", exact: true }).click();
      await waitUntil(async () => application.evaluate(() => globalThis.conversationPreferenceReadFixture.reads > 0), "The native preference read must remain pending during the first conversation render");
      const restoredStart = home.getByRole("button", { name: "Bắt đầu hội thoại", exact: true });
      const restoredRate = home.getByRole("combobox", { name: "Tốc độ đọc", exact: true });
      const restoredVoice = home.getByRole("combobox", { name: "Giọng đọc", exact: true });
      const restoredMode = home.getByRole("combobox", { name: "Phản hồi AI", exact: true });
      assert.equal(await restoredStart.isDisabled(), true, "Generation must wait for the pending saved preferences");
      for (const control of [restoredRate, restoredVoice, restoredMode]) assert.equal(await control.isEnabled(), true);
      const callsBeforePreferences = providerCalls;
      await restoredRate.selectOption("0.65");
      await restoredRate.selectOption(String(savedConversationPreferences.rate));
      assert.equal(await restoredStart.isDisabled(), true);
      assert.equal(providerCalls, callsBeforePreferences, "Loading preferences and editing controls must not generate an AI turn");
      await application.evaluate(() => globalThis.conversationPreferenceReadFixture.release());
      await waitUntil(async () => (await home.getByRole("combobox", { name: "Tốc độ đọc", exact: true }).inputValue()) === String(savedConversationPreferences.rate), "The saved reading rate must reload on the new application origin");
      await waitUntil(async () => restoredStart.isEnabled(), "The first turn must become available after preferences finish loading");
      assert.equal(await home.getByRole("combobox", { name: "Giọng đọc", exact: true }).inputValue(), savedConversationPreferences.voiceURI);
      assert.equal(await home.getByRole("combobox", { name: "Phản hồi AI", exact: true }).inputValue(), savedConversationPreferences.responseMode);
      await home.screenshot({ path: path.join(outputDirectory, "conversation-preferences-verified.png"), fullPage: true });
      await restoredStart.click();
      await waitUntil(async () => providerCalls === callsBeforePreferences + 1, "The first restored conversation turn must reach the native provider");
      assert.equal(providerVoiceEfforts.at(-1), "high", "The first restored turn must use the saved detailed response mode");
      await waitUntil(async () => home.evaluate(() => window.__conversationPlayback.calls.length === 1), "The first restored reply must use the saved playback preferences");
      const restoredPlayback = await home.evaluate(() => window.__conversationPlayback.calls[0]);
      assert.equal(restoredPlayback.voiceURI, savedConversationPreferences.voiceURI);
      assert.ok(Math.abs(restoredPlayback.rate - savedConversationPreferences.rate) < 1e-6, "The restored reply must use the saved rate within native float precision");
      assert.equal(restoredPlayback.localService, true);
      previousOriginGuard.closeAllConnections();
      await new Promise((resolve) => previousOriginGuard.close(resolve));
      previousOriginGuard = null;
      console.log("PASS conversation preference persistence: a delayed native read blocks the first AI turn while controls stay editable; selected voice, rate and detailed mode survive restart on a different loopback origin and apply to the first reply.");
    }
    await home.goto(`${new URL(home.url()).origin}/review`);
    await home.getByText("hello", { exact: true }).waitFor();
    await home.getByRole("button", { name: "Lật thẻ xem đáp án (Phím Space)", exact: true }).click();
    await home.getByRole("button", { name: /Nhớ tốt \(Good\)/ }).click();
    await home.getByRole("heading", { name: /^(Review Completed!|Đã hoàn thành toàn bộ Flashcards!)$/ }).waitFor();
    const reopenedSettings = await openSettings();
    const publicSettings = await reopenedSettings.evaluate(() => window.desktopSetup.getSettings());
    assert.equal(publicSettings.hasApiKey, true);
    assert.equal(publicSettings.apiKey, undefined);
    assert.equal(publicSettings.databaseUrl, undefined);
    assert.equal(publicSettings.storageMode, "local");
    assert.equal(await reopenedSettings.locator("#api-key").inputValue(), "");
    assert.equal(await reopenedSettings.locator("#server-url").count(), 0);
    await closeApplication();
    const reviewed = await openSqlite(userData, databaseDirectory);
    try {
      const card = await reviewed.flashcard.findFirstOrThrow({ where: { vocabItemId: lesson.vocabItems[0].id }, include: { reviewLogs: true } });
      assert.equal(card.reps, 1);
      assert.equal(card.reviewLogs.length, 1);
      assert.equal(card.reviewLogs[0].rating, "Good");
    } finally { await reviewed.$disconnect(); }
    if (postgresUrl) {
      application = await launch();
      home = await homeWindow();
      const postgresSettings = await openSettings();
      await postgresSettings.locator("#storage-mode").selectOption("postgres");
      await postgresSettings.locator("#database-url").fill(postgresUrl);
      await postgresSettings.locator("#test-database-button").click();
      await postgresSettings.locator("#form-message.success").waitFor();
      assert.equal((await postgresSettings.evaluate(() => window.desktopSetup.getSettings())).storageMode, "local");
      const beforeSave = openPostgres(databaseDirectory, postgresUrl);
      try {
        const rows = await beforeSave.$queryRawUnsafe("SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1", postgresFixtureSchema);
        assert.deepEqual(rows, [], "Testing PostgreSQL must not create its application schema");
      } finally { await beforeSave.$disconnect(); }
      await saveSettings(postgresSettings);
      home = await homeWindow("postgres");
      assert.equal(await home.getByText(fixtureTitle, { exact: true }).count(), 0);
      const encryptedSettings = JSON.parse(await fs.readFile(path.join(userData, "settings.json"), "utf8"));
      assert.equal(encryptedSettings.storageMode, "postgres");
      assert.equal(Object.hasOwn(encryptedSettings, "databaseUrl"), false);
      assert.equal(JSON.stringify(encryptedSettings).includes(postgresUrl), false);
      assert.equal(JSON.stringify(encryptedSettings).includes(new URL(postgresUrl).password), false);
      const publicPostgres = await (await openSettings()).evaluate(() => window.desktopSetup.getSettings());
      assert.equal(publicPostgres.hasDatabaseUrl, true);
      assert.equal(publicPostgres.databaseUrl, undefined);
      assert.equal(publicPostgres.databaseTarget.host, "127.0.0.1");
      assert.equal(publicPostgres.databaseTarget.database, "desktop_fixture");
      assert.equal(publicPostgres.databaseTarget.schema, postgresFixtureSchema);
      await closeApplication();

      const postgresTitle = "PostgreSQL persistence fixture";
      const postgresLesson = await seedLesson(userData, databaseDirectory, { databaseUrl: postgresUrl, title: postgresTitle });
      application = await launch();
      home = await homeWindow("postgres");
      await home.getByText(postgresTitle, { exact: true }).waitFor();
      assert.equal(await home.getByText(fixtureTitle, { exact: true }).count(), 0);
      const localSettings = await openSettings();
      assert.equal(await localSettings.locator("#database-url").inputValue(), "");
      await localSettings.locator("#storage-mode").selectOption("local");
      await saveSettings(localSettings);
      home = await homeWindow();
      await home.getByText(fixtureTitle, { exact: true }).waitFor();
      assert.equal(await home.getByText(postgresTitle, { exact: true }).count(), 0);
      await closeApplication();
      const localAfterSwitch = await openSqlite(userData, databaseDirectory);
      try {
        assert.equal(await localAfterSwitch.lesson.count({ where: { id: postgresLesson.id } }), 0);
        const card = await localAfterSwitch.flashcard.findFirstOrThrow({ where: { vocabItemId: lesson.vocabItems[0].id }, include: { reviewLogs: true } });
        assert.equal(card.reps, 1);
        assert.equal(card.reviewLogs.length, 1);
      } finally { await localAfterSwitch.$disconnect(); }
      const postgresAfterSwitch = openPostgres(databaseDirectory, postgresUrl);
      try {
        assert.equal(await postgresAfterSwitch.lesson.count({ where: { id: postgresLesson.id } }), 1);
        assert.equal(await postgresAfterSwitch.lesson.count({ where: { id: lesson.id } }), 0);
      } finally { await postgresAfterSwitch.$disconnect(); }
    }
    if (providerFailure) throw providerFailure;
    assert.deepEqual(providerKinds, ["probe", "writing", "voice", "voice", ...(speechFixture ? ["voice", "voice", "voice"] : [])]);
    assert.deepEqual(providerVoiceEfforts, ["low", "high", ...(speechFixture ? ["medium", "low", "high"] : [])]);
    assert.equal(providerCalls, speechFixture ? 7 : 4);
    console.log(`PASS Electron ${packaged ? "packaged" : "development"}: standalone local startup, no website/login, Windows encryption, read-only PostgreSQL failure, SQLite persistence across restarts, JSON lesson sections, vocabulary and flashcard grade Server Actions, writing+voice through native bundled Codex, HTTP access/origin checks, settings reload, backend shutdown.${postgresUrl ? " PostgreSQL Settings save+restart, encrypted URL, read-only probe, isolated storage switch passed." : " PostgreSQL successful connection skipped (no fixture URL)."} Provider calls: ${providerCalls}.`);
  } catch (error) {
    const page = application?.windows().find((window) => window.url().startsWith("http:")) || application?.windows()[0];
    await page?.screenshot({ path: path.join(outputDirectory, "standalone-failed.png"), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await application?.close().catch(() => {});
    if (previousOriginGuard) {
      previousOriginGuard.closeAllConnections();
      await new Promise((resolve) => previousOriginGuard.close(resolve));
    }
    if (postgresUrl) {
      const fixture = openPostgres(databaseDirectory, postgresUrl);
      try { await fixture.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${postgresFixtureSchema}" CASCADE`); }
      finally { await fixture.$disconnect(); }
    }
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    const ownedDirectory = path.resolve(temporaryDirectory);
    if (path.dirname(ownedDirectory) !== temporaryRoot || !path.basename(ownedDirectory).startsWith("english-summary-ui-smoke-")) throw new Error("Refusing to clean an unexpected smoke-test directory.");
    await fs.rm(ownedDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

smoke().catch((error) => { console.error(error); process.exitCode = 1; });
