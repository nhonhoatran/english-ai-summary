const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const path = require("node:path");
const { LocalApplication, runtimeEnvironment } = require("../../desktop/local-application.cjs");

const settings = {
  storageMode: "local", databaseUrl: "", profileId: "desktop-profile-fixture",
  apiKey: "fixture-ai-secret-never-sent-to-backend", baseUrl: "https://provider.example.test/v1",
  headers: { "x-provider-secret": "fixture-provider-secret" }, model: "fixture-model", timeoutMs: 10000,
};

class UtilityChild extends EventEmitter {
  constructor() {
    super();
    this.messages = [];
    this.killCount = 0;
  }

  postMessage(message) { this.messages.push(message); }
  kill() { this.killCount++; return true; }
}

function fixture(t) {
  const launches = [];
  let exitCount = 0;
  const application = new LocalApplication({
    resourceRoot: path.resolve("release/desktop-fixture/resources"),
    userData: path.resolve("release/desktop-fixture/profile"),
    utilityProcess: {
      fork(modulePath, args, options) {
        const child = new UtilityChild();
        launches.push({ modulePath, args, options, child });
        return child;
      },
    },
    onExit: () => { exitCount++; },
  });
  t.after(() => application.stop());
  return { application, launches, exitCount: () => exitCount };
}

function ready(child, overrides = {}) {
  child.emit("message", { type: "ready", port: 41237, sessionToken: "fixture-signed-session", ...overrides });
}

test("local runtime environment excludes website, provider, database, and Node injection settings", (t) => {
  const changed = {
    DATABASE_URL: "postgresql://web-secret@example.invalid/website",
    AUTH_SECRET: "fixture-web-auth-secret",
    GEMINI_API_KEY: "fixture-web-provider-secret",
    OPENCODE_API_KEY: "fixture-fallback-secret",
    NODE_OPTIONS: "--require=untrusted-startup.js",
    DESKTOP_ACCESS_TOKEN: "stale-launch-token",
    ENGLISH_SUMMARY_DESKTOP: "0",
    NODE_ENV: "development",
  };
  const previous = Object.fromEntries(Object.keys(changed).map((key) => [key, process.env[key]]));
  Object.assign(process.env, changed);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  const environment = runtimeEnvironment();
  for (const key of Object.keys(changed).filter((key) => !["NODE_ENV", "ENGLISH_SUMMARY_DESKTOP"].includes(key))) {
    assert.equal(environment[key], undefined, `${key} must not enter the local backend`);
  }
  assert.equal(environment.NODE_ENV, "production");
  assert.equal(environment.ENGLISH_SUMMARY_DESKTOP, "1");
  assert.equal(environment.NEXT_TELEMETRY_DISABLED, "1");
});

test("local launch sends only storage settings and accepts a private loopback endpoint", async (t) => {
  const { application, launches } = fixture(t);
  const pending = application.start(settings);
  const launch = launches[0];
  assert.equal(path.basename(launch.modulePath), "local-server.cjs");
  assert.equal(launch.options.cwd, application.resourceRoot);
  assert.equal(launch.options.stdio, "ignore");
  assert.deepEqual(launch.args, []);
  const message = launch.child.messages[0];
  assert.equal(message.appDirectory, path.join(application.resourceRoot, "application"));
  assert.equal(message.databaseDirectory, path.join(application.resourceRoot, "database"));
  assert.equal(message.userData, application.userData);
  assert.deepEqual(message.settings, { storageMode: "local", databaseUrl: "", profileId: settings.profileId });
  assert.match(message.accessToken, /^[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(message).includes(settings.apiKey), false);
  assert.equal(JSON.stringify(message).includes("fixture-provider-secret"), false);
  ready(launch.child);
  const connection = await pending;
  assert.equal(connection.origin, "http://127.0.0.1:41237");
  assert.equal(connection.accessToken, message.accessToken);
  assert.equal(connection.sessionToken, "fixture-signed-session");
  assert.equal(application.connection, connection);
  assert.equal(launch.child.listenerCount("message"), 0);
});

test("explicit stop clears the connection and does not report an unexpected exit", async (t) => {
  const { application, launches, exitCount } = fixture(t);
  const pending = application.start(settings);
  ready(launches[0].child);
  await pending;
  application.stop();
  application.stop();
  launches[0].child.emit("exit", 0);
  assert.equal(application.child, null);
  assert.equal(application.connection, null);
  assert.equal(launches[0].child.killCount, 1);
  assert.equal(exitCount(), 0);
});

test("unexpected backend exit clears its endpoint and notifies the host once", async (t) => {
  const { application, launches, exitCount } = fixture(t);
  const pending = application.start(settings);
  ready(launches[0].child);
  await pending;
  launches[0].child.emit("exit", 1);
  launches[0].child.emit("exit", 1);
  assert.equal(application.child, null);
  assert.equal(application.connection, null);
  assert.equal(exitCount(), 1);
});

test("malformed ready endpoints never become active connections", async (t) => {
  for (const port of [0, -1, 65536, 3.5, "41237", undefined]) {
    const { application, launches } = fixture(t);
    const pending = application.start(settings);
    const rejected = assert.rejects(pending, /không hợp lệ/);
    ready(launches[0].child, { port });
    await rejected;
    assert.equal(application.connection, null);
    assert.equal(application.child, null);
    assert.equal(launches[0].child.killCount, 1);
  }
});

test("startup error rejects safely and removes startup listeners", async (t) => {
  const { application, launches } = fixture(t);
  const pending = application.start(settings);
  const rejected = assert.rejects(pending, /Không mở được dữ liệu/);
  launches[0].child.emit("message", { type: "error", message: "Không mở được dữ liệu." });
  await rejected;
  assert.equal(application.connection, null);
  assert.equal(launches[0].child.killCount, 1);
  assert.equal(launches[0].child.listenerCount("message"), 0);
  assert.equal(launches[0].child.listenerCount("exit"), 0);
});

test("backend exit before ready rejects without publishing an endpoint", async (t) => {
  const { application, launches, exitCount } = fixture(t);
  const pending = application.start(settings);
  const rejected = assert.rejects(pending, /đã dừng/);
  launches[0].child.emit("exit", 1);
  await rejected;
  assert.equal(application.connection, null);
  assert.equal(application.child, null);
  assert.equal(exitCount(), 0);
});

test("a stopped launch cannot publish a late ready connection", async (t) => {
  const { application, launches } = fixture(t);
  const pending = application.start(settings);
  const rejected = assert.rejects(pending, /hủy|đã dừng/);
  application.stop();
  ready(launches[0].child);
  await rejected;
  assert.equal(application.connection, null);
  assert.equal(launches[0].child.killCount, 1);
});

test("stop cancels a pending launch without waiting for a child exit event", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { application, launches } = fixture(t);
  const pending = application.start(settings);
  const rejected = assert.rejects(pending, /bị hủy/);
  application.stop();
  await rejected;
  assert.equal(application.connection, null);
  assert.equal(launches[0].child.killCount, 1);
  assert.equal(launches[0].child.listenerCount("message"), 0);
  assert.equal(launches[0].child.listenerCount("exit"), 0);
});

test("restarting invalidates old launch messages and rotates the access token", async (t) => {
  const { application, launches } = fixture(t);
  const first = application.start(settings);
  const firstRejected = assert.rejects(first, /hủy|đã dừng/);
  const second = application.start(settings);
  ready(launches[0].child, { port: 41236 });
  ready(launches[1].child, { port: 41238 });
  await firstRejected;
  assert.equal((await second).origin, "http://127.0.0.1:41238");
  assert.equal(application.child, launches[1].child);
  assert.equal(launches[0].child.killCount, 1);
  assert.notEqual(launches[0].child.messages[0].accessToken, launches[1].child.messages[0].accessToken);
});

test("startup timeout kills the child and releases listeners even when no exit event arrives", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { application, launches } = fixture(t);
  const pending = application.start(settings);
  const rejected = assert.rejects(pending, /quá thời gian/);
  t.mock.timers.tick(90000);
  await rejected;
  assert.equal(application.connection, null);
  assert.equal(application.child, null);
  assert.equal(launches[0].child.killCount, 1);
  assert.equal(launches[0].child.listenerCount("message"), 0);
  assert.equal(launches[0].child.listenerCount("exit"), 0);
});
