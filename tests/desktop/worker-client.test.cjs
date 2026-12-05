const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DesktopWorkerClient } = require("../../desktop/worker-client.cjs");

const TOKEN_A = "a".repeat(64);
const TOKEN_B = "b".repeat(64);
const job = (id) => ({ id, prompt: `Lesson ${id}`, jsonSchema: { type: "object" } });
const settings = (overrides = {}) => ({ serverUrl: "https://lessons.example.test", baseUrl: "https://provider.example.test/v1", model: "fixture-model", apiKey: "fixture-key-never-forward-to-web", timeoutMs: 10000, headers: {}, ...overrides });
const response = (value, status = 200) => new Response(JSON.stringify(value), { status });
const settle = () => new Promise(setImmediate);
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

function clientFixture(t, handler, generate = async () => '{"ok":true}') {
  const calls = [];
  let cancelCount = 0;
  const client = new DesktopWorkerClient({
    session: { fetch: async (url, options) => { const body = options.body ? JSON.parse(options.body) : undefined; calls.push({ url, ...options, body }); return handler(url, options, body); } },
    runtime: { generate, cancel: () => { cancelCount++; } },
    getSettings: () => settings(),
  });
  t.after(() => client.stop());
  return { client, calls, cancelCount: () => cancelCount };
}

test("worker keeps heartbeats running while CLI is busy and processes queued jobs exactly once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const first = deferred();
  const completions = [];
  const jobs = [job("first"), job("second")];
  const generated = [];
  const fixture = clientFixture(t, (url, options, body) => {
    if (body?.action === "register") return response({ token: TOKEN_A });
    if (body?.action === "complete") { completions.push(body); return response({ ok: true }); }
    if (options.method === "DELETE") return response({ ok: true });
    if (new URL(url).searchParams.get("busy") === "1") return response({ job: null });
    return response({ job: jobs.shift() ?? null });
  }, async (_settings, request) => {
    generated.push(request.id);
    return request.id === "first" ? first.promise : '{"ok":true}';
  });
  fixture.client.start();
  await settle();
  assert.deepEqual(generated, ["first"]);
  t.mock.timers.tick(1000);
  await settle();
  const heartbeat = fixture.calls.filter((call) => call.method === "GET").at(-1);
  assert.equal(new URL(heartbeat.url).searchParams.get("busy"), "1");
  assert.equal(jobs.length, 1);
  first.resolve('{"ok":true}');
  await settle();
  t.mock.timers.tick(1000);
  await settle();
  assert.deepEqual(generated, ["first", "second"]);
  assert.deepEqual(completions.map((result) => result.jobId), ["first", "second"]);
  for (const call of fixture.calls) {
    assert.equal(JSON.stringify(call.body ?? null).includes("fixture-key-never-forward-to-web"), false);
    assert.equal(call.headers["ENGLISH_SUMMARY_CODEX_KEY"], undefined);
  }
});

test("worker sends sanitized failure without CLI diagnostics or key", async (t) => {
  const queued = [job("failure")];
  const fixture = clientFixture(t, (_url, options, body) => {
    if (body?.action === "register") return response({ token: TOKEN_A });
    if (options.method === "GET") return response({ job: queued.shift() ?? null });
    return response({ ok: true });
  }, async () => { throw new Error("private provider response and fixture-key-never-forward-to-web"); });
  fixture.client.start();
  await settle();
  const result = fixture.calls.find((call) => call.body?.action === "complete");
  assert.deepEqual(result.body, { action: "complete", jobId: "failure", error: true });
  assert.equal(result.headers.Authorization, `Bearer ${TOKEN_A}`);
});

test("worker revokes a session and ignores an old result after changing website", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let current = settings();
  const pending = deferred();
  const fixture = clientFixture(t, (url, options, body) => {
    if (body?.action === "register") return response({ token: url.includes("second.example.test") ? TOKEN_B : TOKEN_A });
    if (options.method === "GET") return response({ job: options.headers.Authorization === `Bearer ${TOKEN_A}` ? job("old") : null });
    return response({ ok: true });
  }, () => pending.promise);
  fixture.client.getSettings = () => current;
  fixture.client.start();
  await settle();
  fixture.client.stop();
  current = settings({ serverUrl: "https://second.example.test" });
  fixture.client.start();
  await settle();
  pending.resolve('{"old":true}');
  await settle();
  assert.equal(fixture.calls.some((call) => call.body?.action === "complete"), false);
  const revoke = fixture.calls.find((call) => call.method === "DELETE");
  assert.equal(new URL(revoke.url).origin, "https://lessons.example.test");
  assert.equal(revoke.headers.Authorization, `Bearer ${TOKEN_A}`);
  assert.equal(fixture.client.token, TOKEN_B);
});

test("worker clears a lost lease and cancels the active CLI before reconnecting", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let polls = 0;
  const pending = deferred();
  const fixture = clientFixture(t, (_url, options, body) => {
    if (body?.action === "register") return response({ token: TOKEN_A });
    if (options.method === "GET") return ++polls === 1 ? response({ job: job("running") }) : response({ error: "expired" }, 409);
    return response({ ok: true });
  }, () => pending.promise);
  fixture.client.start();
  await settle();
  const before = fixture.cancelCount();
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(fixture.client.token, null);
  assert.ok(fixture.cancelCount() > before);
  fixture.client.stop();
  pending.resolve('{"ok":true}');
  await settle();
  assert.equal(fixture.calls.some((call) => call.body?.action === "complete"), false);
});

test("worker does not accept malformed registration tokens", async (t) => {
  const fixture = clientFixture(t, () => response({ token: "not-a-valid-token" }));
  fixture.client.start();
  await settle();
  assert.equal(fixture.client.token, null);
  assert.equal(fixture.calls.some((call) => call.method === "GET"), false);
});

test("worker heartbeats do not take queued jobs while Settings is testing the same runtime", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const queued = [job("queued-during-settings")];
  let generated = 0;
  const fixture = clientFixture(t, (url, options, body) => {
    if (body?.action === "register") return response({ token: TOKEN_A });
    if (options.method === "GET") return response({ job: new URL(url).searchParams.has("busy") ? null : queued.shift() ?? null });
    return response({ ok: true });
  }, async () => { generated++; return '{"ok":true}'; });
  fixture.client.runtime.active = {};
  fixture.client.start();
  await settle();
  assert.equal(queued.length, 1);
  assert.equal(generated, 0);
  assert.equal(new URL(fixture.calls.find((call) => call.method === "GET").url).searchParams.get("busy"), "1");
  fixture.client.runtime.active = null;
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(generated, 1);
  assert.equal(queued.length, 0);
});

test("worker stops reading an oversized streamed job before buffering the full response", async (t) => {
  let cancelled = false;
  const fixture = clientFixture(t, () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(1024 * 1024));
      controller.enqueue(new Uint8Array(1024 * 1024));
      controller.enqueue(new Uint8Array(1));
    },
    cancel() { cancelled = true; },
  })));
  await assert.rejects(fixture.client.request(settings(), "GET", undefined, TOKEN_A), /quá lớn/);
  assert.equal(cancelled, true);
  assert.equal(fixture.client.controllers.size, 0);
});
