const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough, Writable } = require("node:stream");
const { execFile } = require("node:child_process");
const path = require("node:path");
const { promisify } = require("node:util");
const { SpeechRuntime, SPEECH_LIMITS } = require("../../desktop/speech-runtime.cjs");

function spawner(handle) {
  const calls = [];
  const spawnProcess = (executable, args, options) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.killCount = 0;
    let payload = "";
    child.stdin = new Writable({ write(chunk, _encoding, callback) { payload += chunk.toString(); callback(); } });
    child.stdin.on("finish", () => { void handle({ ...call, request: JSON.parse(payload) }); });
    child.kill = () => { child.killCount++; queueMicrotask(() => child.emit("close", 1)); return true; };
    const call = { executable, args, options, child };
    calls.push(call);
    return child;
  };
  return { spawnProcess, calls };
}

function answer(child, value) {
  child.stdout.write(JSON.stringify(value));
  child.emit("close", 0);
}

function fixture(handle, options = {}) {
  const mock = spawner(handle || (({ child, request }) => answer(child,
    request.action === "capabilities" ? { ok: true, locales: ["en-US"] } : { ok: true, text: "I learn English every day." })));
  return { ...mock, runtime: new SpeechRuntime({ platform: "win32", ...options, spawnProcess: mock.spawnProcess }) };
}

const shortAudio = () => new Uint8Array(3200);
const isCode = (code) => (error) => error.code === code && !error.message.includes("PRIVATE_DIAGNOSTIC");
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

test("speech runs a fixed system helper and passes only bounded audio data through stdin", async (t) => {
  const priorKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "PRIVATE_DIAGNOSTIC";
  t.after(() => { if (priorKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = priorKey; });
  const { runtime, calls } = fixture();
  t.after(() => runtime.close());
  const caps = await runtime.capabilities();
  assert.equal(caps.available, true);
  assert.deepEqual(caps.locales, ["en-US"]);
  assert.equal(caps.sampleRate, 16000);
  const pcm = shortAudio();
  pcm[0] = 45;
  assert.deepEqual(await runtime.transcribe({ id: "one", locale: "en-US", pcm }), { text: "I learn English every day." });
  assert.equal(pcm[0], 45, "The caller's audio buffer must not be cleared or changed");
  assert.equal(calls.length, 2);
  for (const { executable, args, options } of calls) {
    assert.equal(executable, path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"));
    assert.deepEqual(args.slice(0, 4), ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand"]);
    assert.equal(options.windowsHide, true);
    assert.equal(options.shell, false);
    assert.equal(options.env.OPENAI_API_KEY, undefined);
    assert.equal(options.env.DATABASE_URL, undefined);
    const source = Buffer.from(args[4], "base64").toString("utf16le");
    assert.match(source, /RecognizeAsync\(RecognizeMode.Multiple\)/);
    assert.doesNotMatch(source, /SetInputToDefaultAudioDevice|SetInputToWaveFile|PRIVATE_DIAGNOSTIC/);
    assert.equal(source.includes("I learn English every day."), false);
  }
  assert.equal(calls[0].args[4], calls[1].args[4], "Request data must never change executable code");
});

test("invalid PCM, locale, sample rate and request IDs never launch a helper", async (t) => {
  const { runtime, calls } = fixture();
  t.after(() => runtime.close());
  const valid = { id: "one", locale: "en-US", pcm: shortAudio() };
  for (const changes of [
    { pcm: new Uint8Array(0) }, { pcm: new Uint8Array(3) },
    { pcm: new Uint8Array(SPEECH_LIMITS.maxAudioBytes + 2) }, { pcm: [1, 2] },
    { pcm: new Int16Array(2) }, { locale: "en-US;Read-Host" },
    { sampleRate: 48000 }, { id: "../../voice" }, { id: "" },
  ]) await assert.rejects(runtime.transcribe({ ...valid, ...changes }), isCode("invalid-audio"));
  assert.equal(calls.length, 0);
});

test("missing engine and missing language are explicit without trying another recognizer", async (t) => {
  const absent = fixture(({ child }) => answer(child, { ok: true, locales: [] }));
  const available = fixture();
  t.after(() => { absent.runtime.close(); available.runtime.close(); });
  assert.equal((await absent.runtime.capabilities()).available, false);
  await assert.rejects(absent.runtime.transcribe({ id: "none", locale: "en-US", pcm: shortAudio() }), isCode("engine-unavailable"));
  await assert.rejects(available.runtime.transcribe({ id: "chinese", locale: "zh-CN", pcm: shortAudio() }), isCode("unsupported-language"));
  assert.equal(available.calls.length, 1, "Do not attempt transcription with the wrong language");
  const unsupported = new SpeechRuntime({ platform: "linux" });
  t.after(() => unsupported.close());
  assert.equal((await unsupported.capabilities()).available, false);
});

test("only one transcription runs and an old cancel cannot cancel its replacement", async (t) => {
  const transcriptions = [];
  const { runtime } = fixture(({ child, request }) => {
    if (request.action === "capabilities") answer(child, { ok: true, locales: ["en-US"] });
    else transcriptions.push(child);
  });
  t.after(() => runtime.close());
  await runtime.capabilities();
  const first = runtime.transcribe({ id: "first", locale: "en-US", pcm: shortAudio() });
  const firstRejection = assert.rejects(first, isCode("cancelled"));
  await nextTurn();
  await assert.rejects(runtime.transcribe({ id: "parallel", locale: "en-US", pcm: shortAudio() }), isCode("busy"));
  assert.equal(runtime.cancel("first"), true);
  await firstRejection;
  assert.equal(transcriptions[0].killCount, 1);
  const second = runtime.transcribe({ id: "second", locale: "en-US", pcm: shortAudio() });
  await nextTurn();
  assert.equal(runtime.cancel("first"), false);
  assert.equal(transcriptions[1].killCount, 0);
  answer(transcriptions[0], { ok: true, text: "Old result must be ignored." });
  answer(transcriptions[1], { ok: true, text: "New answer." });
  assert.deepEqual(await second, { text: "New answer." });
  assert.equal(runtime.active, null);
});

test("cancelling during a pending capability probe promptly releases the transcription", async (t) => {
  let probe;
  const { runtime } = fixture(({ child }) => { probe = child; });
  t.after(() => runtime.close());
  const pending = runtime.transcribe({ id: "pending", locale: "en-US", pcm: shortAudio() });
  const rejected = assert.rejects(pending, isCode("cancelled"));
  assert.equal(runtime.cancel("pending"), true);
  await rejected;
  await nextTurn();
  assert.equal(runtime.active, null);
  answer(probe, { ok: true, locales: ["en-US"] });
});

test("timeout kills the helper and sanitized errors never expose diagnostics", async (t) => {
  let hung;
  const { runtime } = fixture(({ child, request }) => {
    if (request.action === "capabilities") answer(child, { ok: true, locales: ["en-US"] });
    else { hung = child; child.stderr.write("PRIVATE_DIAGNOSTIC microphone data"); }
  }, { timeoutMs: 20 });
  t.after(() => runtime.close());
  await assert.rejects(runtime.transcribe({ id: "timeout", locale: "en-US", pcm: shortAudio() }), isCode("timeout"));
  assert.equal(hung.killCount, 1);
  assert.equal(runtime.active, null);
});

test("oversized helper output, invalid JSON and silence fail clearly", async (t) => {
  for (const response of ["oversized", "invalid", "silence"]) {
    const { runtime, calls } = fixture(({ child, request }) => {
      if (request.action === "capabilities") { answer(child, { ok: true, locales: ["en-US"] }); return; }
      if (response === "oversized") child.stdout.write("x".repeat(SPEECH_LIMITS.maxOutputBytes + 1));
      else if (response === "invalid") { child.stdout.write("PRIVATE_DIAGNOSTIC invalid JSON"); child.emit("close", 0); }
      else answer(child, { ok: false, code: "no-speech" });
    });
    t.after(() => runtime.close());
    await assert.rejects(runtime.transcribe({ id: response, locale: "en-US", pcm: shortAudio() }), isCode(response === "silence" ? "no-speech" : "engine-unavailable"));
    if (response === "oversized") assert.equal(calls[1].child.killCount, 1);
  }
});

test("native timeout and oversized transcripts preserve useful safe errors", async (t) => {
  for (const code of ["timeout", "transcript-too-long"]) {
    const { runtime } = fixture(({ child, request }) => answer(child, request.action === "capabilities"
      ? { ok: true, locales: ["en-US"] } : { ok: false, code }));
    t.after(() => runtime.close());
    await assert.rejects(runtime.transcribe({ id: code, locale: "en-US", pcm: shortAudio() }), isCode(code));
  }
  const { runtime } = fixture(({ child, request }) => answer(child, request.action === "capabilities"
    ? { ok: true, locales: ["en-US"] } : { ok: true, text: "x".repeat(SPEECH_LIMITS.maxTranscriptChars + 1) }));
  t.after(() => runtime.close());
  await assert.rejects(runtime.transcribe({ id: "oversized-text", locale: "en-US", pcm: shortAudio() }), isCode("transcript-too-long"));
});

test("cancelAll kills helpers, permits reuse and close prevents future work", async () => {
  let shouldWait = true;
  const { runtime, calls } = fixture(({ child, request }) => {
    if (request.action === "capabilities") answer(child, { ok: true, locales: ["en-US"] });
    else if (!shouldWait) answer(child, { ok: true, text: "Fresh answer." });
  });
  const pending = runtime.transcribe({ id: "before-navigation", locale: "en-US", pcm: shortAudio() });
  const rejected = assert.rejects(pending, isCode("cancelled"));
  await nextTurn();
  runtime.cancelAll();
  await rejected;
  assert.equal(calls[1].child.killCount, 1);
  shouldWait = false;
  assert.deepEqual(await runtime.transcribe({ id: "after-navigation", locale: "en-US", pcm: shortAudio() }), { text: "Fresh answer." });
  runtime.close();
  await assert.rejects(runtime.transcribe({ id: "closed", locale: "en-US", pcm: shortAudio() }), isCode("cancelled"));
  assert.equal((await runtime.capabilities()).available, false);
});

async function syntheticSpeech() {
  const script = String.raw`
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
  return Buffer.from(stdout.trim(), "base64");
}

test("native Windows dictation recognizes multiple synthesized sentences without files or microphone input", { skip: process.platform !== "win32", timeout: 40000 }, async (t) => {
  const runtime = new SpeechRuntime();
  t.after(() => runtime.close());
  const capabilities = await runtime.capabilities();
  assert.equal(capabilities.available, true, "A Windows speech recognizer is required for this native integration test");
  assert.ok(capabilities.locales.includes("en-US"), "The English speech feature must be installed for this native fixture");
  const pcm = await syntheticSpeech();
  assert.ok(pcm.byteLength > 32000);
  const { text } = await runtime.transcribe({ id: "native-synthetic", locale: "en-US", pcm });
  assert.match(text.toLowerCase(), /friend/);
  assert.match(text.toLowerCase(), /learn english/);
  t.diagnostic(`Native synthesized fixture transcript: ${text}`);
  await assert.rejects(runtime.transcribe({ id: "native-silence", locale: "en-US", pcm: new Uint8Array(32000) }), isCode("no-speech"));
});
