const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { ConversationPreferencesStore, PREFERENCE_LIMITS } = require("../../desktop/conversation-preferences.cjs");

const preference = (overrides = {}) => ({ rate: 0.85, voiceURI: "fixture-local-voice", responseMode: "fast", ...overrides });

async function temporaryProfile(t) {
  const temporaryRoot = await fs.realpath(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(temporaryRoot, "desktop-conversation-preferences-test-"));
  t.after(async () => {
    const owned = path.resolve(directory);
    assert.equal(path.dirname(owned), temporaryRoot);
    assert.ok(path.basename(owned).startsWith("desktop-conversation-preferences-test-"));
    await fs.rm(owned, { recursive: true, force: true });
  });
  return directory;
}

test("conversation preferences persist by normalized locale across store and profile restarts", async (t) => {
  const directory = await temporaryProfile(t);
  const store = new ConversationPreferencesStore(directory);
  assert.equal(await store.get("en-US"), null);
  assert.deepEqual(await fs.readdir(directory), []);
  await store.set("en-US", preference());
  await store.set("zh-CN", preference({ rate: 0.65, voiceURI: "", responseMode: "detailed" }));
  const reopened = new ConversationPreferencesStore(directory);
  assert.deepEqual(await reopened.get("EN-us"), preference());
  assert.deepEqual(await reopened.get("zh-cn"), preference({ rate: 0.65, voiceURI: "", responseMode: "detailed" }));
  const isolated = new ConversationPreferencesStore(path.join(directory, "another-profile"));
  assert.equal(await isolated.get("en-US"), null);
  assert.deepEqual(await fs.readdir(directory), ["conversation-preferences.json"]);
  const disk = JSON.parse(await fs.readFile(path.join(directory, "conversation-preferences.json"), "utf8"));
  assert.equal(disk.version, 1);
  assert.deepEqual(Object.keys(disk.locales).sort(), ["en-us", "zh-cn"]);
});

test("queued updates preserve every locale and a read waits for the last accepted write", async (t) => {
  const directory = await temporaryProfile(t);
  const store = new ConversationPreferencesStore(directory);
  const accepted = preference();
  const first = store.set("en-US", accepted);
  accepted.rate = 1.5;
  assert.deepEqual(await store.get("en-US"), preference());
  await first;
  const writes = [store.set("zh-CN", preference({ voiceURI: "fixture-chinese" })), store.set("en-US", preference({ rate: 0.65, responseMode: "balanced" }))];
  assert.deepEqual(await store.get("en-US"), preference({ rate: 0.65, responseMode: "balanced" }));
  await Promise.all(writes);
  assert.deepEqual(await store.get("zh-CN"), preference({ voiceURI: "fixture-chinese" }));
  assert.deepEqual(await fs.readdir(directory), ["conversation-preferences.json"]);
});

test("invalid preference payloads and locale paths fail before creating or replacing files", async (t) => {
  const directory = await temporaryProfile(t);
  const store = new ConversationPreferencesStore(directory);
  for (const locale of [null, "en", "../settings.json", "en-US/../../settings.json", "__proto__", "en-" + "a".repeat(40)]) {
    assert.throws(() => store.set(locale, preference()), /không hợp lệ/);
    await assert.rejects(store.get(locale), /không hợp lệ/);
  }
  for (const value of [null, [], {}, { rate: 1, voiceURI: "" }, preference({ rate: NaN }), preference({ rate: Infinity }),
    preference({ rate: "1" }), preference({ rate: PREFERENCE_LIMITS.minRate / 2 }), preference({ rate: PREFERENCE_LIMITS.maxRate + 1 }),
    preference({ voiceURI: null }), preference({ voiceURI: "x".repeat(PREFERENCE_LIMITS.maxVoiceUriChars + 1) }),
    preference({ responseMode: "ultra" }), { ...preference(), apiKey: "must-not-be-stored" }]) {
    assert.throws(() => store.set("en-US", value), /không hợp lệ/);
  }
  assert.deepEqual(await fs.readdir(directory), []);
  await store.set("en-US", preference());
  const before = await fs.readFile(path.join(directory, "conversation-preferences.json"), "utf8");
  assert.throws(() => store.set("en-US", preference({ rate: -1 })), /không hợp lệ/);
  assert.equal(await fs.readFile(path.join(directory, "conversation-preferences.json"), "utf8"), before);
});

test("malformed and oversized stored preferences recover without discarding valid locale records", async (t) => {
  const directory = await temporaryProfile(t);
  const filename = path.join(directory, "conversation-preferences.json");
  for (const contents of ["{", "null", "[]", JSON.stringify({ version: 2, locales: { "en-us": preference() } }),
    JSON.stringify({ version: 1, locales: [] }), " ".repeat(PREFERENCE_LIMITS.maxBytes + 1)]) {
    await fs.writeFile(filename, contents);
    assert.equal(await new ConversationPreferencesStore(directory).get("en-US"), null);
  }
  await fs.writeFile(filename, JSON.stringify({ version: 1, locales: { "en-us": preference(), "zh-cn": preference({ rate: -5 }), "../settings.json": preference() } }));
  const store = new ConversationPreferencesStore(directory);
  assert.deepEqual(await store.get("en-US"), preference());
  assert.equal(await store.get("zh-CN"), null);
  await store.set("zh-CN", preference({ voiceURI: "" }));
  assert.deepEqual(await store.get("en-US"), preference());
  assert.deepEqual(await store.get("zh-CN"), preference({ voiceURI: "" }));
});

test("locale and encoded-byte limits reject growth while retaining accepted preferences", async (t) => {
  const directory = await temporaryProfile(t);
  const store = new ConversationPreferencesStore(directory);
  const locale = (index) => `en-${index.toString(36).padStart(2, "0")}`;
  await Promise.all(Array.from({ length: PREFERENCE_LIMITS.maxLocales }, (_, index) => store.set(locale(index), preference())));
  await assert.rejects(store.set("fr-FR", preference()), /không hợp lệ/);
  await store.set(locale(0), preference({ rate: 1.3 }));
  assert.equal((await store.get(locale(0))).rate, 1.3);

  const filename = path.join(directory, "conversation-preferences.json");
  const largePreference = preference({ voiceURI: "語".repeat(PREFERENCE_LIMITS.maxVoiceUriChars) });
  const locales = {};
  let next = 0;
  while (Buffer.byteLength(JSON.stringify({ version: 1, locales: { ...locales, [locale(next)]: largePreference } }), "utf8") <= PREFERENCE_LIMITS.maxBytes) {
    locales[locale(next++)] = largePreference;
  }
  assert.ok(next < PREFERENCE_LIMITS.maxLocales, "The byte limit must be reached independently of the locale count");
  const before = JSON.stringify({ version: 1, locales });
  await fs.writeFile(filename, before);
  const reopened = new ConversationPreferencesStore(directory);
  await assert.rejects(reopened.set(locale(next), largePreference), /không hợp lệ/);
  assert.equal(await fs.readFile(filename, "utf8"), before);
  assert.deepEqual(await fs.readdir(directory), ["conversation-preferences.json"]);
});

test("filesystem errors are sanitized and do not poison subsequent preference writes", async (t) => {
  const directory = await temporaryProfile(t);
  const blocked = path.join(directory, "private-profile-path");
  const blockedFile = path.join(blocked, "conversation-preferences.json");
  await fs.mkdir(blockedFile, { recursive: true });
  const store = new ConversationPreferencesStore(blocked);
  await assert.rejects(store.get("en-US"), (error) => /tùy chọn hội thoại/.test(error.message) && !error.message.includes(blocked));
  await assert.rejects(store.set("en-US", preference()), (error) => /tùy chọn hội thoại/.test(error.message) && !error.message.includes(blocked));
  await fs.rmdir(blockedFile);
  await store.set("en-US", preference());
  assert.deepEqual(await store.get("en-US"), preference());
});

test("closing preferences flushes accepted writes before a new app instance reads them", async (t) => {
  const directory = await temporaryProfile(t);
  const store = new ConversationPreferencesStore(directory);
  const writing = store.set("en-US", preference({ responseMode: "detailed" }));
  const closing = store.close();
  await closing;
  await writing;
  const reopened = new ConversationPreferencesStore(directory);
  assert.deepEqual(await reopened.get("en-US"), preference({ responseMode: "detailed" }));
  assert.throws(() => store.set("en-US", preference()), /đóng|không hợp lệ/);
});
