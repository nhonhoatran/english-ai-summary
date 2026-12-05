class DesktopWorkerClient {
  constructor({ session, runtime, getSettings, onStatus = () => {} }) {
    Object.assign(this, { session, runtime, getSettings, onStatus });
    this.token = null;
    this.stopped = true;
    this.generation = 0;
    this.runningJob = null;
    this.timer = null;
    this.controllers = new Set();
  }

  async request(settings, method, body, token = this.token) {
    const controller = new AbortController();
    this.controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const endpoint = `${settings.serverUrl}/api/desktop-worker${method === "GET" && (this.runningJob || this.runtime.active) ? "?busy=1" : ""}`;
      const response = await this.session.fetch(endpoint, {
        method, redirect: "error", credentials: "include", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json", Origin: new URL(settings.serverUrl).origin,
          ...(settings.accessToken ? { "x-desktop-access": settings.accessToken } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error("Không kết nối được Codex với phần xử lý nội bộ. Mở lại ứng dụng.");
      }
      const reader = response.body?.getReader();
      if (!reader) return {};
      const chunks = [];
      let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 2 * 1024 * 1024) { await reader.cancel(); throw new Error("Yêu cầu từ server quá lớn."); }
          chunks.push(Buffer.from(value));
        }
      } finally { reader.releaseLock(); }
      return size ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
    } finally { clearTimeout(timer); this.controllers.delete(controller); }
  }

  start() {
    this.stop();
    this.stopped = false;
    const generation = this.generation;
    const tick = async () => {
      if (this.stopped || generation !== this.generation) return;
      let interval = 1000;
      const settings = this.getSettings();
      try {
        if (!settings.apiKey) { this.onStatus("Nhập API key trong Settings"); return; }
        if (!this.token) {
          const registered = await this.request(settings, "POST", { action: "register", timeoutMs: settings.timeoutMs }, null);
          if (this.stopped || generation !== this.generation) return;
          if (typeof registered.token !== "string" || !/^[a-f0-9]{64}$/.test(registered.token)) throw new Error("Phần xử lý nội bộ chưa sẵn sàng.");
          this.token = registered.token;
          this.pollIntervalMs = Number.isInteger(registered.pollIntervalMs) && registered.pollIntervalMs >= 100 && registered.pollIntervalMs <= 10000 ? registered.pollIntervalMs : 1000;
        }
        const { job } = await this.request(settings, "GET");
        interval = this.pollIntervalMs || 1000;
        if (this.stopped || generation !== this.generation) return;
        this.onStatus(this.runningJob ? "Codex đang xử lý…" : "Codex sẵn sàng");
        if (job && !this.runningJob) {
          const token = this.token;
          const work = async () => {
            let result;
            try { result = { output: await this.runtime.generate(settings, job) }; }
            catch { result = { error: true }; }
            if (this.stopped || generation !== this.generation) return;
            await this.request(settings, "POST", { action: "complete", jobId: job.id, ...result }, token);
          };
          this.runningJob = work().catch(() => { this.onStatus("Lượt Codex bị ngắt; thử lại trong bài học"); }).finally(() => { this.runningJob = null; });
        }
      } catch {
        if (generation !== this.generation || this.stopped) return;
        this.token = null;
        this.runtime.cancel();
        this.onStatus("Chờ phần xử lý nội bộ");
        interval = 5000;
      } finally {
        if (!this.stopped && generation === this.generation) this.timer = setTimeout(tick, interval);
      }
    };
    void tick();
  }

  stop() {
    this.stopped = true;
    this.generation++;
    clearTimeout(this.timer);
    for (const controller of this.controllers) controller.abort();
    if (this.token) void this.request(this.getSettings(), "DELETE", undefined, this.token).catch(() => {});
    this.token = null;
    this.runtime.cancel();
  }
}

module.exports = { DesktopWorkerClient };
