const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const DEFAULT_DATABASE_SCHEMA = "english_summary_desktop";

const DEFAULTS = Object.freeze({
  storageMode: "local",
  databaseUrl: "",
  baseUrl: "https://api.xingchiapi.com/v1",
  model: "gpt-6.1-sol",
  headers: { "x-openai-actor-authorization": "local-image-extension" },
  timeoutMs: 120000,
});

function normalizeUrl(value, label) {
  let url;
  try { url = new URL(String(value).trim()); } catch { throw new Error(`${label} không hợp lệ.`); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) || url.username || url.password || url.search || url.hash) {
    throw new Error(`${label} cần HTTPS (hoặc HTTP localhost), không chứa thông tin đăng nhập, query hay fragment.`);
  }
  return url.toString().replace(/\/+$/, "");
}

function normalizeDatabaseUrl(value) {
  if (typeof value !== "string" || value.length > 8192 || /[\r\n\x00]/.test(value)) throw new Error("URL PostgreSQL không hợp lệ.");
  if (!value.trim()) return "";
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error("URL PostgreSQL không hợp lệ."); }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || !url.username ||
      !url.pathname.slice(1) || url.pathname.slice(1).includes("/") || url.hash || url.searchParams.has("host")) {
    throw new Error("Nhập URL dạng postgresql://user:password@host:port/database, có thể kèm tham số kết nối.");
  }
  try {
    for (const part of [url.username, url.password, url.pathname]) {
      if (/[\r\n\x00]/.test(decodeURIComponent(part))) throw new Error("Invalid URL component");
    }
  } catch { throw new Error("URL PostgreSQL chứa ký tự không hợp lệ."); }
  const schemas = url.searchParams.getAll("schema");
  const schema = schemas.length ? schemas[0] : DEFAULT_DATABASE_SCHEMA;
  if (schemas.length > 1 || !/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(schema) ||
      ["public", "information_schema"].includes(schema.toLowerCase()) || /^pg_/i.test(schema)) {
    throw new Error("PostgreSQL cần schema riêng cho ứng dụng. Thêm ?schema=ten_schema; không dùng public hoặc schema hệ thống.");
  }
  url.searchParams.set("schema", schema);
  return url.toString();
}

function databaseTarget(databaseUrl) {
  if (!databaseUrl) return null;
  const url = new URL(databaseUrl);
  return {
    host: url.hostname,
    port: url.port || "5432",
    database: decodeURIComponent(url.pathname.slice(1)),
    schema: url.searchParams.get("schema"),
  };
}

function normalizeSettings(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Thiếu thiết lập.");
  const storageMode = value.storageMode ?? DEFAULTS.storageMode;
  if (!["local", "postgres"].includes(storageMode)) throw new Error("Chọn lưu dữ liệu trên máy hoặc PostgreSQL.");
  const databaseUrl = storageMode === "postgres" ? normalizeDatabaseUrl(value.databaseUrl ?? "") : "";
  const profileId = value.profileId ?? randomUUID();
  if (typeof profileId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(profileId)) {
    throw new Error("Hồ sơ dữ liệu ứng dụng không hợp lệ.");
  }
  const baseUrl = normalizeUrl(value.baseUrl, "Địa chỉ API");
  const model = String(value.model ?? "").trim();
  if (!model || model.length > 200 || /[\r\n\x00]/.test(model)) throw new Error("Tên model không hợp lệ.");
  const timeoutMs = Number(value.timeoutMs);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 10000 || timeoutMs > 600000) throw new Error("Thời gian chờ phải từ 10 đến 600 giây.");
  if (!value.headers || typeof value.headers !== "object" || Array.isArray(value.headers) || Object.keys(value.headers).length > 20) throw new Error("Headers phải là một JSON object có tối đa 20 mục.");
  const headers = {};
  for (const [key, item] of Object.entries(value.headers)) {
    if (!/^[a-zA-Z0-9_-]+$/.test(key) || typeof item !== "string" || item.length > 2048 || /[\r\n\x00]/.test(item) || ["authorization", "host", "content-length", "cookie"].includes(key.toLowerCase())) {
      throw new Error("Header không hợp lệ; nhập API key ở ô riêng.");
    }
    headers[key] = item;
  }
  const apiKey = typeof value.apiKey === "string" ? value.apiKey.trim() : "";
  if (apiKey.length > 4096 || /[\r\n\x00]/.test(apiKey)) throw new Error("API key không hợp lệ.");
  return { storageMode, databaseUrl, profileId, baseUrl, model, headers, timeoutMs, apiKey };
}

class SettingsStore {
  constructor(userData, safeStorage) {
    this.file = path.join(userData, "settings.json");
    this.safeStorage = safeStorage;
    this.current = { ...DEFAULTS, profileId: randomUUID(), headers: { ...DEFAULTS.headers }, apiKey: "" };
  }

  async load() {
    let saved;
    try { saved = JSON.parse(await fs.readFile(this.file, "utf8")); }
    catch (error) { if (error.code === "ENOENT") return; throw new Error("Không đọc được thiết lập. Mở Settings để lưu lại."); }
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("Không đọc được thiết lập. Mở Settings để lưu lại.");
    // Legacy website settings become an independent local profile.
    const settings = { ...DEFAULTS, ...saved, profileId: saved.profileId ?? this.current.profileId };
    if (saved.encryptedCredentials) {
      if (!this.safeStorage.isEncryptionAvailable()) throw new Error("Kho mã hóa hệ điều hành chưa sẵn sàng.");
      try {
        const credentials = JSON.parse(this.safeStorage.decryptString(Buffer.from(saved.encryptedCredentials, "base64")));
        settings.apiKey = credentials.apiKey;
        settings.headers = credentials.headers;
        settings.databaseUrl = credentials.databaseUrl ?? "";
      } catch { throw new Error("Không giải mã được key. Nhập lại key trong Settings."); }
    }
    this.current = normalizeSettings(settings);
    if (!saved.profileId || Object.hasOwn(saved, "serverUrl")) await this.persist(this.current);
  }

  publicSettings() {
    const { apiKey, databaseUrl, ...settings } = this.current;
    return { ...settings, hasApiKey: Boolean(apiKey), hasDatabaseUrl: Boolean(databaseUrl), databaseTarget: databaseTarget(databaseUrl) };
  }

  databaseCandidate(value) {
    const storageMode = value?.storageMode ?? this.current.storageMode;
    if (!["local", "postgres"].includes(storageMode)) throw new Error("Chọn lưu dữ liệu trên máy hoặc PostgreSQL.");
    if (value?.databaseUrl !== undefined && typeof value.databaseUrl !== "string") throw new Error("URL PostgreSQL không hợp lệ.");
    const databaseUrl = storageMode === "postgres"
      ? normalizeDatabaseUrl(value?.databaseUrl?.trim() || (this.current.storageMode === "postgres" ? this.current.databaseUrl : ""))
      : "";
    if (storageMode === "postgres" && !databaseUrl) throw new Error("Nhập URL PostgreSQL trước khi tiếp tục.");
    return { storageMode, databaseUrl, profileId: this.current.profileId };
  }

  candidate(value, { requireDatabase = true } = {}) {
    const database = requireDatabase ? this.databaseCandidate(value) : {
      storageMode: this.current.storageMode, databaseUrl: this.current.databaseUrl,
    };
    const settings = normalizeSettings({ ...value, ...database, profileId: this.current.profileId });
    if (!settings.apiKey && this.current.apiKey && settings.baseUrl !== this.current.baseUrl) {
      throw new Error("Nhập lại API key khi đổi địa chỉ API để tránh gửi key cũ sang nhà cung cấp khác.");
    }
    if (!settings.apiKey) settings.apiKey = this.current.apiKey;
    if (!settings.apiKey) throw new Error("Nhập API key trước khi tiếp tục.");
    return settings;
  }

  async save(value) {
    const settings = this.candidate(value);
    await this.persist(settings);
    this.current = settings;
    return this.publicSettings();
  }

  async persist(settings) {
    if (!this.safeStorage.isEncryptionAvailable()) throw new Error("Không lưu key khi kho mã hóa hệ điều hành chưa sẵn sàng.");
    const { apiKey, headers, databaseUrl, ...publicValues } = settings;
    const encryptedCredentials = this.safeStorage.encryptString(JSON.stringify({ apiKey, headers, databaseUrl })).toString("base64");
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.writeFile(`${this.file}.tmp`, JSON.stringify({ ...publicValues, encryptedCredentials }, null, 2), { mode: 0o600 });
    await fs.rename(`${this.file}.tmp`, this.file);
  }
}

module.exports = { DEFAULTS, DEFAULT_DATABASE_SCHEMA, SettingsStore, normalizeSettings, normalizeUrl, normalizeDatabaseUrl, databaseTarget };
