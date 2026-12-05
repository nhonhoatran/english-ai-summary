const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { SettingsStore, DEFAULTS, DEFAULT_DATABASE_SCHEMA, normalizeSettings, normalizeDatabaseUrl } = require("../../desktop/settings.cjs");

function encryptionAdapter() {
  const key = crypto.randomBytes(32);
  return {
    isEncryptionAvailable: () => true,
    encryptString(text) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const encrypted = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
    },
    decryptString(value) {
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, value.subarray(0, 12));
      decipher.setAuthTag(value.subarray(12, 28));
      return Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString("utf8");
    },
  };
}

const settings = (overrides = {}) => ({
  ...DEFAULTS, apiKey: "fixture-secret-not-a-real-key",
  headers: { "x-fixture": "private-header-value" }, ...overrides,
});
const postgresUrl = "postgresql://fixture_user:fixture-db-password@database.example.test:5433/desktop_lessons?sslmode=require";

test("fresh settings use local storage and have no website configuration", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new SettingsStore(dir, encryptionAdapter());
  await store.load();
  const publicValues = store.publicSettings();
  assert.equal(publicValues.storageMode, "local");
  assert.equal(publicValues.hasDatabaseUrl, false);
  assert.equal(publicValues.databaseTarget, null);
  assert.equal(Object.hasOwn(publicValues, "serverUrl"), false);
  assert.equal(Object.hasOwn(publicValues, "databaseUrl"), false);
  assert.match(publicValues.profileId, /^[a-f0-9-]{36}$/);
});

test("settings encrypt API and database credentials, reload, and preserve them on a blank edit", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const adapter = encryptionAdapter();
  const original = new SettingsStore(dir, adapter);
  const profileId = original.current.profileId;
  const saved = await original.save(settings({ storageMode: "postgres", databaseUrl: postgresUrl }));
  assert.equal(saved.hasApiKey, true);
  assert.equal(Object.hasOwn(saved, "apiKey"), false);
  assert.equal(Object.hasOwn(saved, "databaseUrl"), false);
  assert.equal(saved.hasDatabaseUrl, true);
  assert.deepEqual(saved.databaseTarget, {
    host: "database.example.test", port: "5433", database: "desktop_lessons", schema: DEFAULT_DATABASE_SCHEMA,
  });
  const disk = await fs.readFile(path.join(dir, "settings.json"), "utf8");
  assert.equal(disk.includes(settings().apiKey), false);
  assert.equal(disk.includes("private-header-value"), false);
  assert.equal(disk.includes("fixture-db-password"), false);
  assert.equal(disk.includes("database.example.test"), false);
  assert.equal(disk.includes("fixture_user"), false);
  assert.equal(JSON.stringify(saved).includes("fixture-db-password"), false);
  const reopened = new SettingsStore(dir, adapter);
  await reopened.load();
  assert.equal(reopened.current.apiKey, settings().apiKey);
  assert.deepEqual(reopened.current.headers, settings().headers);
  assert.equal(reopened.current.databaseUrl, normalizeDatabaseUrl(postgresUrl));
  assert.equal(reopened.current.profileId, profileId);
  await reopened.save(settings({ storageMode: "postgres", databaseUrl: "", apiKey: "", model: "fixture-model-2", profileId: crypto.randomUUID() }));
  assert.equal(reopened.current.apiKey, settings().apiKey);
  assert.equal(reopened.current.model, "fixture-model-2");
  assert.equal(reopened.current.databaseUrl, normalizeDatabaseUrl(postgresUrl));
  assert.equal(reopened.current.profileId, profileId);
});

test("settings do not write plaintext when OS encryption is unavailable", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new SettingsStore(dir, { isEncryptionAvailable: () => false });
  await assert.rejects(store.save(settings()), /mã hóa/);
  await assert.rejects(fs.access(path.join(dir, "settings.json")), { code: "ENOENT" });
  assert.equal(store.publicSettings().hasApiKey, false);
});

test("old website settings migrate to a stable independent local profile", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, "settings.json"), JSON.stringify({ serverUrl: "https://lessons.example.test/" }));
  const adapter = encryptionAdapter();
  const store = new SettingsStore(dir, adapter);
  await store.load();
  assert.equal(Object.hasOwn(store.current, "serverUrl"), false);
  assert.equal(store.current.storageMode, "local");
  assert.equal(store.current.apiKey, "");
  assert.equal(store.publicSettings().hasApiKey, false);
  const disk = await fs.readFile(path.join(dir, "settings.json"), "utf8");
  assert.equal(disk.includes("lessons.example.test"), false);
  const reopened = new SettingsStore(dir, adapter);
  await reopened.load();
  assert.equal(reopened.current.profileId, store.current.profileId);
});

test("legacy encrypted AI credentials survive removal of the website setting", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const adapter = encryptionAdapter();
  const { apiKey, headers, ...oldPublicSettings } = settings();
  await fs.writeFile(path.join(dir, "settings.json"), JSON.stringify({
    ...oldPublicSettings, serverUrl: "https://legacy.example.test",
    encryptedCredentials: adapter.encryptString(JSON.stringify({ apiKey, headers })).toString("base64"),
  }));
  const store = new SettingsStore(dir, adapter);
  await store.load();
  assert.equal(store.current.apiKey, apiKey);
  assert.deepEqual(store.current.headers, headers);
  assert.equal(store.current.storageMode, "local");
  const disk = await fs.readFile(path.join(dir, "settings.json"), "utf8");
  assert.equal(disk.includes("legacy.example.test"), false);
  assert.equal(disk.includes(apiKey), false);
});

test("settings reject unsafe URLs and authentication header injection", () => {
  for (const overrides of [
    { baseUrl: "http://remote.example.test" },
    { baseUrl: "https://user:password@example.test" },
    { baseUrl: "https://api.example.test/v1?key=secret" },
    { baseUrl: "file:///C:/config" },
    { headers: { Authorization: "Bearer forbidden" } },
    { headers: { "x-header": "value\r\nAuthorization: forbidden" } },
    { timeoutMs: 9999 },
    { model: "model\nmalformed" },
  ]) assert.throws(() => normalizeSettings(settings(overrides)));
  assert.equal(normalizeSettings(settings({ baseUrl: "http://127.0.0.1:3456/v1" })).baseUrl, "http://127.0.0.1:3456/v1");
});

test("PostgreSQL URLs require their own schema and hide credentials in validation errors", () => {
  for (const value of [
    "https://database.example.test/db", "postgresql://database.example.test/db",
    "postgresql://u:p@database.example.test/", "postgresql://u:p@database.example.test/db/extra",
    `${postgresUrl}&schema=public`, `${postgresUrl}&schema=PUBLIC`,
    `${postgresUrl}&schema=pg_catalog`, `${postgresUrl}&schema=pg_temp`,
    `${postgresUrl}&schema=information_schema`, `${postgresUrl}&schema=`,
    `${postgresUrl}&schema=valid&schema=other`, `${postgresUrl}&schema=invalid-name`,
    `${postgresUrl}#fragment`, `${postgresUrl}&host=another-host`,
    "postgresql://u:secret%0Avalue@database.example.test/db",
    null, {},
  ]) {
    assert.throws(() => normalizeDatabaseUrl(value), (error) => {
      assert.equal(error.message.includes("fixture-db-password"), false);
      assert.equal(error.message.includes("secret%0Avalue"), false);
      return true;
    });
  }
  const normalized = new URL(normalizeDatabaseUrl(postgresUrl));
  assert.equal(normalized.searchParams.get("schema"), DEFAULT_DATABASE_SCHEMA);
  assert.equal(normalized.searchParams.get("sslmode"), "require");
  assert.equal(new URL(normalizeDatabaseUrl(`${postgresUrl}&schema=personal_learning`)).searchParams.get("schema"), "personal_learning");
  assert.equal(new URL(normalizeDatabaseUrl("postgres://u:p@127.0.0.1:5432/test" )).protocol, "postgres:");
});

test("switching to local clears saved database credentials and never silently reuses them", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new SettingsStore(dir, encryptionAdapter());
  await assert.rejects(store.save(settings({ storageMode: "postgres", databaseUrl: "" })), /Nhập URL PostgreSQL/);
  await store.save(settings({ storageMode: "postgres", databaseUrl: postgresUrl }));
  const profileId = store.current.profileId;
  await store.save(settings({ storageMode: "local", databaseUrl: postgresUrl, apiKey: "" }));
  assert.equal(store.current.databaseUrl, "");
  assert.equal(store.publicSettings().hasDatabaseUrl, false);
  assert.equal(store.current.profileId, profileId);
  assert.throws(() => store.databaseCandidate({ storageMode: "postgres", databaseUrl: "" }), /Nhập URL PostgreSQL/);
});

test("database and API probes resolve their own settings without saving or requiring each other", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new SettingsStore(dir, encryptionAdapter());
  const database = store.databaseCandidate({ storageMode: "postgres", databaseUrl: postgresUrl });
  assert.equal(database.databaseUrl, normalizeDatabaseUrl(postgresUrl));
  assert.equal(store.current.storageMode, "local");
  const api = store.candidate(settings({ storageMode: "postgres", databaseUrl: "invalid-url" }), { requireDatabase: false });
  assert.equal(api.apiKey, settings().apiKey);
  assert.equal(store.current.apiKey, "");
  await assert.rejects(fs.access(path.join(dir, "settings.json")), { code: "ENOENT" });
});

test("changing API destination requires an explicit key instead of forwarding the saved one", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new SettingsStore(dir, encryptionAdapter());
  await store.save(settings());
  await assert.rejects(store.save(settings({ baseUrl: "https://another-provider.example.test/v1", apiKey: "" })), /Nhập lại API key/);
  assert.equal(store.current.baseUrl, settings().baseUrl);
  assert.equal(store.current.apiKey, settings().apiKey);
  await store.save(settings({ baseUrl: "https://another-provider.example.test/v1", apiKey: "new-fixture-key" }));
  assert.equal(store.current.apiKey, "new-fixture-key");
});
