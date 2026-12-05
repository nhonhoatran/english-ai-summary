const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { existsSync } = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const { createRequire } = require("node:module");
const { CodexRuntime, buildConfig, isolatedEnvironment } = require("../../desktop/codex-runtime.cjs");
const { CONVERSATION_INSTRUCTIONS, normalizeGenerationOptions } = require("../../desktop/codex-generation.cjs");

const fixtureKey = "fixture-secret-not-a-real-key";
const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };
const settings = (overrides = {}) => ({ baseUrl: "http://127.0.0.1:1/v1", model: "fixture-model", apiKey: fixtureKey, headers: { "x-fixture": "native-cli" }, timeoutMs: 10000, ...overrides });

function binaryPath() {
  if (process.platform !== "win32" || process.arch !== "x64") return null;
  const staged = path.resolve(__dirname, "../../desktop/build/codex/bin/codex.exe");
  if (existsSync(staged)) return staged;
  const codexRequire = createRequire(require.resolve("../../desktop/node_modules/@openai/codex/package.json"));
  return path.join(path.dirname(codexRequire.resolve("@openai/codex-win32-x64/package.json")), "vendor", "x86_64-pc-windows-msvc", "bin", "codex.exe");
}

async function fixtureServer(t, handler) {
  const requests = [];
  const sockets = new Set();
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? JSON.parse(raw) : null;
    requests.push({ method: req.method, url: req.url, headers: req.headers, body });
    handler(req, res, body);
  });
  server.on("connection", (socket) => { sockets.add(socket); socket.on("close", () => sockets.delete(socket)); });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { for (const socket of sockets) socket.destroy(); await new Promise((resolve) => server.close(resolve)); });
  return { url: `http://127.0.0.1:${server.address().port}/v1`, requests };
}

function sendAnswer(req, res, text = '{"ok":true}') {
  if (req.method !== "POST" || req.url !== "/v1/responses") { res.writeHead(501); res.end(); return; }
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  const item = { type: "message", id: "msg_fixture", role: "assistant", content: [{ type: "output_text", text }] };
  for (const event of [
    { type: "response.created", response: { id: "resp_fixture", status: "in_progress" } },
    { type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
    { type: "response.output_text.delta", item_id: item.id, output_index: 0, content_index: 0, delta: text },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { id: "resp_fixture", usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
  ]) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  res.end();
}

test("runtime config escapes values and exposes the key only through its dedicated child environment", () => {
  const config = buildConfig(settings({ model: 'fixture"\\model' }));
  assert.equal(config.includes(fixtureKey), false);
  assert.match(config, /env_key = "ENGLISH_SUMMARY_CODEX_KEY"/);
  assert.doesNotMatch(config, /model_reasoning_effort|model_instructions_file/);
  const prior = { OPENAI_API_KEY: process.env.OPENAI_API_KEY, CODEX_HOME: process.env.CODEX_HOME, DATABASE_URL: process.env.DATABASE_URL };
  try {
    process.env.OPENAI_API_KEY = "personal-fixture-key";
    process.env.CODEX_HOME = "personal-codex-dir";
    process.env.DATABASE_URL = "private-fixture-db";
    const environment = isolatedEnvironment(settings(), "isolated-codex-dir", "isolated-work-dir");
    assert.equal(environment.ENGLISH_SUMMARY_CODEX_KEY, fixtureKey);
    assert.equal(environment.CODEX_HOME, "isolated-codex-dir");
    assert.equal(environment.USERPROFILE, "isolated-work-dir");
    assert.equal(environment.HOME, "isolated-work-dir");
    assert.equal(environment.OPENAI_API_KEY, undefined);
    assert.equal(environment.DATABASE_URL, undefined);
    assert.equal(environment.PATH.includes("personal-codex-dir"), false);
  } finally {
    for (const [key, value] of Object.entries(prior)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

test("conversation options allow only supported effort and an internally selected instructions file", () => {
  for (const reasoningEffort of ["low", "medium", "high"]) {
    const generation = { kind: "conversation", reasoningEffort };
    assert.deepEqual(normalizeGenerationOptions(generation), generation);
    const config = buildConfig(settings(), generation, "owned-conversation-instructions.md");
    assert.match(config, new RegExp(`model_reasoning_effort = "${reasoningEffort}"`));
    assert.match(config, /model_instructions_file = "owned-conversation-instructions.md"/);
  }
  for (const invalid of [null, [], { kind: "writing", reasoningEffort: "low" }, { kind: "conversation", reasoningEffort: "ultra" },
    { kind: "conversation", reasoningEffort: { toString: () => "low" } }, { kind: "conversation", reasoningEffort: "low", instructionsPath: "untrusted-path" }]) {
    assert.throws(() => normalizeGenerationOptions(invalid), /Invalid conversation/);
  }
});

test("native bundled CLI uses configured Responses API credentials/model/schema and cleans its isolated files", { skip: !binaryPath(), timeout: 20000 }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-native-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const fixture = await fixtureServer(t, (req, res) => sendAnswer(req, res));
  const runtime = new CodexRuntime({ binaryPath: binaryPath(), userData: dir });
  t.after(() => runtime.close());
  const output = await runtime.generate(settings({ baseUrl: fixture.url, model: "gpt-6.1-sol" }), { prompt: "Return the connection status JSON.", jsonSchema: schema });
  assert.deepEqual(JSON.parse(output), { ok: true });
  const requests = fixture.requests.filter((request) => request.url === "/v1/responses");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers.authorization, `Bearer ${fixtureKey}`);
  assert.equal(requests[0].headers["x-fixture"], "native-cli");
  assert.equal(requests[0].body.model, "gpt-6.1-sol");
  assert.deepEqual(requests[0].body.text.format.schema, schema);
  const tools = requests[0].body.tools ?? [];
  t.diagnostic(`Advertised tool types/names: ${JSON.stringify(tools.map((tool) => tool.name || tool.type))}`);
  assert.deepEqual(tools, []);
  assert.deepEqual(await fs.readdir(runtime.root), []);
  assert.equal(runtime.active, null);
});

test("native conversation profiles reach the provider with lean instructions and do not leak into other jobs", { skip: !binaryPath(), timeout: 20000 }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-native-conversation-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const fixture = await fixtureServer(t, (req, res) => sendAnswer(req, res));
  const runtime = new CodexRuntime({ binaryPath: binaryPath(), userData: dir });
  t.after(() => runtime.close());
  const configured = settings({ baseUrl: fixture.url, model: "gpt-6.1-sol" });
  const job = { prompt: 'Return {"ok":true}.', jsonSchema: schema };
  const marker = CONVERSATION_INSTRUCTIONS.split("\n")[0];
  const run = async (generation) => {
    const output = await runtime.generate(configured, { ...job, ...(generation ? { generation } : {}) });
    assert.deepEqual(JSON.parse(output), { ok: true });
    assert.deepEqual(await fs.readdir(runtime.root), []);
    return fixture.requests.filter((request) => request.url === "/v1/responses").at(-1).body;
  };
  const baseline = await run();
  assert.equal(JSON.stringify(baseline.input).includes(marker), false);
  const sizes = [];
  for (const reasoningEffort of ["low", "medium", "high"]) {
    const body = await run({ kind: "conversation", reasoningEffort });
    assert.equal(body.model, configured.model);
    assert.equal(body.reasoning.effort, reasoningEffort);
    assert.deepEqual(body.tools ?? [], []);
    assert.equal(JSON.stringify(body.input).includes(marker), true);
    assert.ok(Buffer.byteLength(JSON.stringify(body)) < Buffer.byteLength(JSON.stringify(baseline)));
    sizes.push(Buffer.byteLength(JSON.stringify(body)));
  }
  const ordinary = await run();
  assert.equal(JSON.stringify(ordinary.input).includes(marker), false);
  t.diagnostic(`Provider fixture request bytes: ordinary=${Buffer.byteLength(JSON.stringify(baseline))}; conversation low/medium/high=${sizes.join("/")}. Provider generation latency is not measured.`);
});

test("invalid conversation metadata is rejected before native runtime files or processes are created", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-native-conversation-invalid-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const runtime = new CodexRuntime({ binaryPath: path.join(dir, "not-launched.exe"), userData: dir });
  await assert.rejects(runtime.generate(settings(), {
    prompt: "Conversation", jsonSchema: schema,
    generation: { kind: "conversation", reasoningEffort: "low", model: "untrusted-model" },
  }), /Invalid conversation/);
  assert.equal(runtime.active, null);
  assert.deepEqual(await fs.readdir(dir), []);
});

test("native CLI timeout stops the request and cleans isolated files", { skip: !binaryPath(), timeout: 15000 }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-native-timeout-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const fixture = await fixtureServer(t, (req, res) => { if (req.url !== "/v1/responses") { res.writeHead(501); res.end(); } });
  const runtime = new CodexRuntime({ binaryPath: binaryPath(), userData: dir });
  t.after(() => runtime.close());
  const started = Date.now();
  await assert.rejects(runtime.generate(settings({ baseUrl: fixture.url, timeoutMs: 1500 }), { prompt: "Wait for the response.", jsonSchema: schema }), /thời gian chờ/);
  assert.ok(Date.now() - started < 10000);
  assert.deepEqual(await fs.readdir(runtime.root), []);
  assert.equal(runtime.active, null);
});

test("missing bundled executable fails clearly and releases the runtime reservation", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-native-missing-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const runtime = new CodexRuntime({ binaryPath: path.join(dir, "missing.exe"), userData: dir });
  await assert.rejects(runtime.generate(settings(), { prompt: "Connection test", jsonSchema: schema }), /Thiếu runtime/);
  assert.equal(runtime.active, null);
});

test("cancel before native launch prevents API calls and permits a later new run", { skip: !binaryPath(), timeout: 20000 }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-native-cancel-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const fixture = await fixtureServer(t, (req, res) => sendAnswer(req, res));
  const runtime = new CodexRuntime({ binaryPath: binaryPath(), userData: dir });
  t.after(() => runtime.close());
  const pending = runtime.generate(settings({ baseUrl: fixture.url }), { prompt: "Cancelled connection test", jsonSchema: schema });
  runtime.cancel();
  await assert.rejects(pending, /hủy/);
  assert.equal(fixture.requests.length, 0);
  assert.equal(runtime.active, null);
  assert.deepEqual(await fs.readdir(runtime.root), []);
  const output = await runtime.generate(settings({ baseUrl: fixture.url }), { prompt: "New connection test", jsonSchema: schema });
  assert.deepEqual(JSON.parse(output), { ok: true });
});
