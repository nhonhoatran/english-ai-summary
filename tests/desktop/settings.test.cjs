const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { SettingsStore, DEFAULTS, normalizeSettings } = require("../../desktop/settings.cjs");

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
  ...DEFAULTS, serverUrl: "https://lessons.example.test", apiKey: "fixture-secret-not-a-real-key",
  headers: { "x-fixture": "private-header-value" }, ...overrides,
});

test("settings encrypt credentials on disk, reload, and preserve a saved key on a blank edit", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const adapter = encryptionAdapter();
  const original = new SettingsStore(dir, adapter);
  const saved = await original.save(settings());
  assert.equal(saved.hasApiKey, true);
  assert.equal(Object.hasOwn(saved, "apiKey"), false);
  const disk = await fs.readFile(path.join(dir, "settings.json"), "utf8");
  assert.equal(disk.includes(settings().apiKey), false);
  assert.equal(disk.includes("private-header-value"), false);
  const reopened = new SettingsStore(dir, adapter);
  await reopened.load();
  assert.equal(reopened.current.apiKey, settings().apiKey);
  assert.deepEqual(reopened.current.headers, settings().headers);
  await reopened.save(settings({ apiKey: "", model: "fixture-model-2" }));
  assert.equal(reopened.current.apiKey, settings().apiKey);
  assert.equal(reopened.current.model, "fixture-model-2");
});

test("settings do not write plaintext when OS encryption is unavailable", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = new SettingsStore(dir, { isEncryptionAvailable: () => false });
  await assert.rejects(store.save(settings()), /mã hóa/);
  await assert.rejects(fs.access(path.join(dir, "settings.json")), { code: "ENOENT" });
  assert.equal(store.publicSettings().hasApiKey, false);
});

test("old URL-only settings migrate without credentials from the machine", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "desktop-settings-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, "settings.json"), JSON.stringify({ serverUrl: "https://lessons.example.test/" }));
  const store = new SettingsStore(dir, encryptionAdapter());
  await store.load();
  assert.equal(store.current.serverUrl, "https://lessons.example.test");
  assert.equal(store.current.apiKey, "");
  assert.equal(store.publicSettings().hasApiKey, false);
});

test("settings reject unsafe URLs and authentication header injection", () => {
  for (const overrides of [
    { serverUrl: "http://remote.example.test" },
    { serverUrl: "https://user:password@example.test" },
    { serverUrl: "https://example.test/subpath" },
    { baseUrl: "https://api.example.test/v1?key=secret" },
    { baseUrl: "file:///C:/config" },
    { headers: { Authorization: "Bearer forbidden" } },
    { headers: { "x-header": "value\r\nAuthorization: forbidden" } },
    { timeoutMs: 9999 },
    { model: "model\nmalformed" },
  ]) assert.throws(() => normalizeSettings(settings(overrides)));
  assert.equal(normalizeSettings(settings({ baseUrl: "http://127.0.0.1:3456/v1" })).baseUrl, "http://127.0.0.1:3456/v1");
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
