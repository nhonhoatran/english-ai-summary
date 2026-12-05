const fs = require("node:fs/promises");
const path = require("node:path");

const DEFAULTS = Object.freeze({
  serverUrl: "",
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
  if (label === "Địa chỉ website" && url.pathname !== "/") throw new Error("Địa chỉ website phải là địa chỉ gốc, không có đường dẫn con.");
  return url.toString().replace(/\/+$/, "");
}

function normalizeSettings(value) {
  if (!value || typeof value !== "object") throw new Error("Thiếu thiết lập.");
  const serverUrl = normalizeUrl(value.serverUrl, "Địa chỉ website");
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
  return { serverUrl, baseUrl, model, headers, timeoutMs, apiKey };
}

class SettingsStore {
  constructor(userData, safeStorage) {
    this.file = path.join(userData, "settings.json");
    this.safeStorage = safeStorage;
    this.current = { ...DEFAULTS, headers: { ...DEFAULTS.headers }, apiKey: "" };
  }

  async load() {
    let saved;
    try { saved = JSON.parse(await fs.readFile(this.file, "utf8")); }
    catch (error) { if (error.code === "ENOENT") return; throw new Error("Không đọc được thiết lập. Mở Settings để lưu lại."); }
    // Migrate the old URL-only settings without copying any personal CLI config.
    const settings = normalizeSettings({ ...DEFAULTS, ...saved });
    if (saved.encryptedCredentials) {
      if (!this.safeStorage.isEncryptionAvailable()) throw new Error("Kho mã hóa hệ điều hành chưa sẵn sàng.");
      try {
        const credentials = JSON.parse(this.safeStorage.decryptString(Buffer.from(saved.encryptedCredentials, "base64")));
        settings.apiKey = credentials.apiKey;
        settings.headers = credentials.headers;
      } catch { throw new Error("Không giải mã được key. Nhập lại key trong Settings."); }
    }
    this.current = normalizeSettings(settings);
  }

  publicSettings() {
    const { apiKey, ...settings } = this.current;
    return { ...settings, hasApiKey: Boolean(apiKey) };
  }

  candidate(value) {
    const settings = normalizeSettings(value);
    if (!settings.apiKey && this.current.apiKey && settings.baseUrl !== this.current.baseUrl) {
      throw new Error("Nhập lại API key khi đổi địa chỉ API để tránh gửi key cũ sang nhà cung cấp khác.");
    }
    if (!settings.apiKey) settings.apiKey = this.current.apiKey;
    if (!settings.apiKey) throw new Error("Nhập API key trước khi tiếp tục.");
    return settings;
  }

  async save(value) {
    const settings = this.candidate(value);
    if (!this.safeStorage.isEncryptionAvailable()) throw new Error("Không lưu key khi kho mã hóa hệ điều hành chưa sẵn sàng.");
    const { apiKey, headers, ...publicValues } = settings;
    const encryptedCredentials = this.safeStorage.encryptString(JSON.stringify({ apiKey, headers })).toString("base64");
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.writeFile(`${this.file}.tmp`, JSON.stringify({ ...publicValues, encryptedCredentials }, null, 2), { mode: 0o600 });
    await fs.rename(`${this.file}.tmp`, this.file);
    this.current = settings;
    return this.publicSettings();
  }
}

module.exports = { DEFAULTS, SettingsStore, normalizeSettings, normalizeUrl };
