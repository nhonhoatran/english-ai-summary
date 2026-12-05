// Run: node scripts/test-desktop-bridge.cjs [--production] [--native]
// --production requires an existing successful Next build.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createHmac } = require("node:crypto");
const fs = require("node:fs/promises");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const root = path.resolve(__dirname, "..");
const secret = "desktop-bridge-fixture-auth-secret-32-characters";
const password = "desktop-bridge-fixture-password";
const fixtureKey = "desktop-bridge-fixture-not-a-real-api-key";
const referenceAnswer = "I learn English every day.";
const writing = { referenceAnswer, viMeaning: "Tôi học tiếng Anh mỗi ngày.", userAnswer: referenceAnswer };
const answer = { isCorrect: true, score: 100, feedback: "Fixture evaluation passed.", suggestion: null };
const expected = { isCorrect: true, score: 100, feedback: answer.feedback };
const shutdown = new AbortController();
const native = process.argv.includes("--native");
const production = process.argv.includes("--production");
const mode = production ? "production" : "development";
assert.ok(process.argv.slice(2).every((argument) => ["--native", "--production"].includes(argument)), "Usage: node scripts/test-desktop-bridge.cjs [--production] [--native]");

function cookie(userId) {
  // Match signSession in src/lib/auth/auth-cookie.ts without calling the login DB.
  const payload = Buffer.from(JSON.stringify({ userId, phone: "0000000000", issuedAt: Date.now() })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `auth_session=${payload}.${signature}`;
}

function sanitize(value) {
  return String(value).replace(/\x1b\[[0-9;]*m/g, "")
    .replaceAll(secret, "[fixture-secret]").replaceAll(password, "[fixture-password]").replaceAll(fixtureKey, "[fixture-api-key]")
    .replace(/auth_session=[^\s;"']+/g, "auth_session=[redacted]")
    .replace(/\b[a-f0-9]{64}\b/gi, "[worker-token]")
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[database-url]");
}

async function childEnvironment(directory) {
  const allowed = new Set(["systemroot", "windir", "comspec", "pathext", "path", "temp", "tmp", "lang", "lc_all"]);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase())));
  // Only collect variable NAMES. Empty overrides prevent Next dotenv reloads
  // from importing credentials even when its forceReload path is used.
  for (const name of [".env", ".env.local", `.env.${mode}`, `.env.${mode}.local`]) {
    let content;
    try { content = await fs.readFile(path.join(root, name), "utf8"); }
    catch (error) { if (error.code === "ENOENT") continue; throw error; }
    for (const match of content.matchAll(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)) {
      if (!allowed.has(match[1].toLowerCase())) env[match[1]] = "";
    }
  }
  return {
    ...env,
    __NEXT_PROCESSED_ENV: "true", NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: mode,
    DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:1/desktop_bridge_fixture",
    TEST_DATABASE_URL: "", DIRECT_URL: "", SHADOW_DATABASE_URL: "",
    AUTH_SECRET: secret, APP_PASSWORD: password, SKIP_ENV_VALIDATION: "false",
    AI_PROVIDER: "codex-cli", CODEX_CLI_PATH: path.join(directory, "deliberately-missing-codex.exe"), CODEX_TIMEOUT_MS: "5000",
    GEMINI_API_KEY: "", GOOGLE_API_KEY: "", OPENAI_API_KEY: "", OPENCODE_API_KEY: "", CRON_SECRET: "",
    DESKTOP_CODEX_IDLE_TIMEOUT_MS: "30000", DESKTOP_CODEX_JOB_TIMEOUT_MS: "10000", DESKTOP_CODEX_POLL_INTERVAL_MS: "100",
    DESKTOP_CODEX_MAX_WORKERS: "8", DESKTOP_CODEX_MAX_WORKERS_PER_USER: "4", DESKTOP_CODEX_MAX_PENDING_JOBS: "8",
    DESKTOP_CODEX_MAX_PENDING_PER_WORKER: "2", DESKTOP_CODEX_MAX_PAYLOAD_BYTES: String(2 * 1024 * 1024),
    CODEX_HOME: path.join(directory, "server-codex-home"), HOME: directory, USERPROFILE: directory,
    APPDATA: path.join(directory, "appdata"), LOCALAPPDATA: path.join(directory, "localappdata"),
  };
}

async function listen(server) {
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  return server.address().port;
}

async function unusedPort() {
  const server = net.createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function stopServer(server) {
  if (!server?.child.pid || server.child.exitCode !== null) return;
  if (process.platform === "win32") {
    await new Promise((resolve) => {
      const killer = spawn(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(server.child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      killer.once("error", () => { server.child.kill(); resolve(); });
      killer.once("close", resolve);
    });
  } else {
    try { process.kill(-server.child.pid, "SIGTERM"); } catch { server.child.kill("SIGTERM"); }
  }
  await Promise.race([server.closed, delay(3000)]);
  if (server.child.exitCode === null) server.child.kill("SIGKILL");
}

async function startServer(directory) {
  if (production) await fs.access(path.join(root, ".next", "BUILD_ID"));
  // Next dev owns/checks its own lock. Next start only reads the existing build.
  const port = await unusedPort();
  const args = [require.resolve("next/dist/bin/next"), ...(production ? ["start"] : ["dev", "--webpack"]), "--hostname", "127.0.0.1", "--port", String(port)];
  const child = spawn(process.execPath, args, {
    cwd: root, env: await childEnvironment(directory), windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"],
  });
  const server = { child, origin: `http://127.0.0.1:${port}`, logs: "", spawnError: null, closed: new Promise((resolve) => child.once("close", resolve)) };
  const append = (chunk) => { server.logs = (server.logs + sanitize(chunk)).slice(-16000); };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  child.on("error", (error) => { server.spawnError = error; });
  return server;
}

async function request(server, pathname, { method = "GET", authCookie = cookie("bridge-fixture-user"), token, body, headers = {}, timeout = 45000 } = {}) {
  const response = await fetch(`${server.origin}${pathname}`, {
    method, redirect: "manual", signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(timeout)]),
    headers: { ...(authCookie ? { Cookie: authCookie } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let result;
  try { result = JSON.parse(text); } catch { result = { error: "Non-JSON response" }; }
  return { status: response.status, body: result, headers: response.headers };
}

async function ready(server) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (server.spawnError) throw server.spawnError;
    assert.equal(server.child.exitCode, null, "Next server exited before becoming ready");
    try { if ((await request(server, "/api/desktop-worker", { timeout: 2500 })).status === 401) return; }
    catch (error) { if (shutdown.signal.aborted) throw error; }
    await delay(150, undefined, { signal: shutdown.signal });
  }
  throw new Error("Next server did not become ready in 60 seconds");
}

function startWriting(server, token) {
  // Attach the rejection handler immediately while the worker is being polled.
  return request(server, "/api/check-writing", { method: "POST", body: writing, headers: { "x-desktop-worker": token } })
    .catch((error) => ({ status: 0, body: { error: sanitize(error.message) } }));
}

async function nextJob(server, token) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const response = await request(server, "/api/desktop-worker", { token });
    assert.equal(response.status, 200);
    if (response.body.job) return response.body.job;
    await delay(100, undefined, { signal: shutdown.signal });
  }
  throw new Error("No desktop job arrived in 15 seconds");
}

async function complete(server, token, job, output = JSON.stringify(answer)) {
  return request(server, "/api/desktop-worker", { method: "POST", token, body: { action: "complete", jobId: job.id, output } });
}

async function nativeOutput(directory, job) {
  const { CodexRuntime } = require("../desktop/codex-runtime.cjs");
  const binaryPath = path.join(root, "desktop", "build", "codex", "bin", "codex.exe");
  assert.equal(process.platform, "win32", "--native currently requires the staged Windows runtime");
  await fs.access(binaryPath);
  const calls = [];
  const provider = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      calls.push({ method: req.method, url: req.url, authorization: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
      if (req.url !== "/v1/responses" || req.method !== "POST") { res.writeHead(501); res.end(); return; }
      const text = JSON.stringify(answer);
      const item = { type: "message", id: "msg_bridge_fixture", role: "assistant", content: [{ type: "output_text", text }] };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const event of [
        { type: "response.created", response: { id: "resp_bridge_fixture", status: "in_progress" } },
        { type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
        { type: "response.output_text.delta", item_id: item.id, output_index: 0, content_index: 0, delta: text },
        { type: "response.output_item.done", output_index: 0, item },
        { type: "response.completed", response: { id: "resp_bridge_fixture", usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
      ]) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      res.end();
    } catch { res.writeHead(400); res.end(); }
  });
  const runtime = new CodexRuntime({ binaryPath, userData: directory });
  try {
    const port = await listen(provider);
    const output = await runtime.generate({ baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: fixtureKey, model: "gpt-6.1-sol", headers: {}, timeoutMs: 10000 }, job);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].authorization, `Bearer ${fixtureKey}`);
    assert.equal(calls[0].body.model, "gpt-6.1-sol");
    assert.deepEqual(calls[0].body.text.format.schema, job.jsonSchema);
    assert.deepEqual(calls[0].body.tools ?? [], []);
    assert.deepEqual(await fs.readdir(runtime.root), []);
    return output;
  } finally {
    runtime.close();
    provider.closeAllConnections();
    await new Promise((resolve) => provider.close(resolve));
  }
}

async function smoke(server, directory) {
  let checks = 0;
  const pass = (label) => { checks++; console.log(`PASS ${label}`); };
  const otherCookie = cookie("bridge-fixture-other-user");
  assert.equal((await request(server, "/api/desktop-worker", { authCookie: "" })).status, 307);
  assert.equal((await request(server, "/api/desktop-worker", { authCookie: "auth_session=invalid" })).status, 307);
  assert.equal((await request(server, "/api/desktop-worker", { method: "POST", body: { action: "register" }, headers: { Origin: "https://other-origin.invalid" } })).status, 403);
  assert.equal((await request(server, "/api/desktop-worker", { method: "POST", body: { action: "register" }, headers: { "Content-Type": "text/plain" } })).status, 415);
  pass("missing/invalid sessions, cross-origin registration and wrong content type are rejected");

  const registered = await request(server, "/api/desktop-worker", { method: "POST", body: { action: "register", timeoutMs: 10000 } });
  assert.equal(registered.status, 201);
  assert.equal(registered.headers.get("cache-control"), "no-store");
  assert.match(registered.body.token, /^[a-f0-9]{64}$/);
  const token = registered.body.token;
  assert.equal((await request(server, "/api/desktop-worker", { token, authCookie: otherCookie })).status, 403);
  pass("registration issues an owner-bound token and refuses another signed-in user");

  const invalid = await startWriting(server, "f".repeat(64));
  assert.equal(invalid.status, 500);
  assert.match(invalid.body.error, /Desktop Codex is disconnected/);
  assert.doesNotMatch(invalid.body.error, /deliberately-missing|ENOENT|CLI was not found|CLI exited/);
  pass("invalid desktop token fails without falling back to the deliberately missing server CLI");

  const pending = startWriting(server, token);
  const job = await nextJob(server, token);
  assert.match(job.id, /^[a-zA-Z0-9-]+$/);
  assert.ok(job.prompt.includes(referenceAnswer));
  assert.deepEqual(job.jsonSchema, {
    type: "object", properties: { isCorrect: { type: "boolean" }, score: { type: "integer" }, feedback: { type: "string" }, suggestion: { anyOf: [{ type: "string" }, { type: "null" }] } },
    required: ["isCorrect", "score", "feedback", "suggestion"], additionalProperties: false,
  });
  assert.equal(JSON.stringify(job).includes(token), false);
  assert.deepEqual((await request(server, "/api/desktop-worker", { token })).body, { job: null });
  assert.equal((await complete(server, token, job, native ? await nativeOutput(directory, job) : JSON.stringify(answer))).status, 200);
  const result = await pending;
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, expected);
  assert.equal((await complete(server, token, job)).status, 409);
  pass(`writing request -> strict-schema job -> ${native ? "bundled native CLI + loopback Responses" : "fixture completion"} -> validated writing response; null optional field restored; no duplicate job`);

  const invalidResult = startWriting(server, token);
  const invalidJob = await nextJob(server, token);
  assert.equal((await complete(server, token, invalidJob, JSON.stringify({ ...answer, score: 101 }))).status, 200);
  assert.equal((await invalidResult).status, 500);
  pass("the writing endpoint rejects a JSON result outside its business score range");

  const first = startWriting(server, token);
  const second = startWriting(server, token);
  const firstJob = await nextJob(server, token);
  assert.deepEqual((await request(server, "/api/desktop-worker?busy=1", { token })).body, { job: null });
  assert.equal((await complete(server, token, firstJob)).status, 200);
  const secondJob = await nextJob(server, token);
  assert.notEqual(secondJob.id, firstJob.id);
  assert.equal((await complete(server, token, secondJob)).status, 200);
  for (const response of await Promise.all([first, second])) { assert.equal(response.status, 200); assert.deepEqual(response.body, expected); }
  pass("busy heartbeat preserves the second queued request and both requests finish once");

  const cancelled = startWriting(server, token);
  const cancelledJob = await nextJob(server, token);
  assert.equal((await request(server, "/api/desktop-worker", { method: "DELETE", token, authCookie: otherCookie })).status, 403);
  assert.equal((await request(server, "/api/desktop-worker", { method: "DELETE", token })).status, 200);
  const cancelledResult = await cancelled;
  assert.equal(cancelledResult.status, 500);
  assert.match(cancelledResult.body.error, /disconnected before completing/);
  assert.equal((await request(server, "/api/desktop-worker", { token })).status, 409);
  assert.equal((await complete(server, token, cancelledJob)).status, 409);
  pass("DELETE cancels in-flight writing, invalidates the worker and refuses stale completion");
  return checks;
}

async function main() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-bridge-smoke-"));
  let server;
  const interrupt = () => shutdown.abort(new Error("Desktop bridge smoke interrupted"));
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    server = await startServer(directory);
    await ready(server);
    console.log(`Next ${mode} HTTP smoke ready at ${server.origin}; fixture credentials and unreachable fixture DB only.`);
    const checks = await smoke(server, directory);
    console.log(`PASS ${checks} desktop bridge HTTP checks (${mode}; ${native ? "native CLI enabled" : "manual JSON fixture"}).`);
  } catch (error) {
    console.error(`FAIL ${sanitize(error.message)}`);
    if (server?.logs) console.error(`Sanitized Next log tail:\n${server.logs.slice(-8000)}`);
    process.exitCode = 1;
  } finally {
    shutdown.abort();
    await stopServer(server);
    await fs.rm(directory, { recursive: true, force: true });
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
  }
}

main().catch((error) => { console.error(`FAIL ${sanitize(error.message)}`); process.exitCode = 1; });
