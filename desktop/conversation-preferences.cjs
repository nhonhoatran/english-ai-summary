const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const PREFERENCE_LIMITS = Object.freeze({ maxBytes: 64 * 1024, maxLocales: 32, maxVoiceUriChars: 1024, minRate: 0.1, maxRate: 10 });
const RESPONSE_MODES = new Set(["fast", "balanced", "detailed"]);

function preferenceError() {
  return new Error("Tùy chọn hội thoại không hợp lệ.");
}

function normalizeLocale(locale) {
  if (typeof locale !== "string" || locale.length > 35 || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){1,3}$/i.test(locale)) throw preferenceError();
  return locale.toLowerCase();
}

function validatePreferences(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== 3 || Object.keys(value).some((key) => !["rate", "voiceURI", "responseMode"].includes(key)) ||
      !Number.isFinite(value.rate) || value.rate < PREFERENCE_LIMITS.minRate || value.rate > PREFERENCE_LIMITS.maxRate ||
      typeof value.voiceURI !== "string" || value.voiceURI.length > PREFERENCE_LIMITS.maxVoiceUriChars ||
      !RESPONSE_MODES.has(value.responseMode)) throw preferenceError();
  return { rate: value.rate, voiceURI: value.voiceURI, responseMode: value.responseMode };
}

class ConversationPreferencesStore {
  constructor(userData) {
    this.directory = path.resolve(userData);
    this.filename = path.join(this.directory, "conversation-preferences.json");
    this.pending = Promise.resolve();
    this.closed = false;
  }

  async read() {
    try {
      if ((await fs.stat(this.filename)).size > PREFERENCE_LIMITS.maxBytes) return {};
      const data = JSON.parse(await fs.readFile(this.filename, "utf8"));
      if (data?.version !== 1 || !data.locales || typeof data.locales !== "object" || Array.isArray(data.locales) ||
          Object.keys(data.locales).length > PREFERENCE_LIMITS.maxLocales) return {};
      const locales = {};
      for (const [locale, value] of Object.entries(data.locales)) {
        try { locales[normalizeLocale(locale)] = validatePreferences(value); }
        catch { /* Ignore malformed preferences without breaking the application. */ }
      }
      return locales;
    } catch (error) {
      if (error.code === "ENOENT" || error instanceof SyntaxError) return {};
      throw new Error("Không đọc được tùy chọn hội thoại trên máy.");
    }
  }

  async get(locale) {
    const key = normalizeLocale(locale);
    await this.pending.catch(() => {});
    const values = await this.read();
    return values[key] ?? null;
  }

  set(locale, value) {
    if (this.closed) throw new Error("Ứng dụng đang đóng, không thể lưu tùy chọn mới.");
    const key = normalizeLocale(locale);
    const preferences = validatePreferences(value);
    const operation = this.pending.catch(() => {}).then(async () => {
      const locales = await this.read();
      if (!(key in locales) && Object.keys(locales).length >= PREFERENCE_LIMITS.maxLocales) throw preferenceError();
      locales[key] = preferences;
      const data = JSON.stringify({ version: 1, locales });
      if (Buffer.byteLength(data, "utf8") > PREFERENCE_LIMITS.maxBytes) throw preferenceError();
      const temporary = path.join(this.directory, `conversation-preferences-${randomUUID()}.tmp`);
      try {
        await fs.mkdir(this.directory, { recursive: true });
        await fs.writeFile(temporary, data, { encoding: "utf8", mode: 0o600, flag: "wx" });
        await fs.rename(temporary, this.filename);
      } catch {
        throw new Error("Không lưu được tùy chọn hội thoại trên máy. Lựa chọn hiện tại vẫn dùng được trong phiên này.");
      } finally {
        await fs.rm(temporary, { force: true }).catch(() => {});
      }
    });
    this.pending = operation;
    return operation;
  }

  async close() {
    this.closed = true;
    await this.pending.catch(() => {});
  }
}

module.exports = { ConversationPreferencesStore, PREFERENCE_LIMITS };
