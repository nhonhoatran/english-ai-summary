const path = require("node:path");
const { randomBytes } = require("node:crypto");

function runtimeEnvironment() {
  const allowed = new Set(["systemroot", "windir", "comspec", "pathext", "temp", "tmp", "path", "lang", "lc_all"]);
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase()))),
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    ENGLISH_SUMMARY_DESKTOP: "1",
  };
}

class LocalApplication {
  constructor({ utilityProcess, resourceRoot, userData, onExit = () => {} }) {
    Object.assign(this, { utilityProcess, resourceRoot, userData, onExit });
    this.child = null;
    this.connection = null;
    this.cancelStart = null;
  }

  async start(settings) {
    this.stop();
    const accessToken = randomBytes(32).toString("hex");
    const child = this.utilityProcess.fork(path.join(__dirname, "local-server.cjs"), [], {
      cwd: this.resourceRoot,
      env: runtimeEnvironment(),
      stdio: "ignore",
      serviceName: "English AI Summary local runtime",
    });
    this.child = child;
    try {
      const ready = await new Promise((resolve, reject) => {
        let settled = false;
        const timeout = setTimeout(() => finish(new Error("Khởi động ứng dụng quá thời gian. Kiểm tra nơi lưu dữ liệu rồi thử lại.")), 90000);
        const finish = (error, result) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          child.removeListener("message", receive);
          child.removeListener("exit", fail);
          this.cancelStart = null;
          if (error) reject(error); else resolve(result);
        };
        const receive = (message) => {
          if (message?.type === "ready") finish(null, message);
          else if (message?.type === "error") finish(new Error(message.message));
        };
        const fail = () => finish(new Error("Phần xử lý nội bộ đã dừng. Mở Settings để thử lại."));
        child.on("message", receive);
        child.once("exit", fail);
        this.cancelStart = () => finish(new Error("Khởi động ứng dụng đã bị hủy."));
        child.postMessage({
          action: "start", accessToken, userData: this.userData,
          appDirectory: path.join(this.resourceRoot, "application"),
          databaseDirectory: path.join(this.resourceRoot, "database"),
          settings: { storageMode: settings.storageMode, databaseUrl: settings.databaseUrl, profileId: settings.profileId },
        });
      });
      if (this.child !== child) throw new Error("Khởi động ứng dụng đã bị hủy.");
      if (!Number.isInteger(ready.port) || ready.port < 1 || ready.port > 65535 || typeof ready.sessionToken !== "string") {
        throw new Error("Phần xử lý nội bộ trả thông tin không hợp lệ.");
      }
      this.connection = { origin: `http://127.0.0.1:${ready.port}`, accessToken, sessionToken: ready.sessionToken };
      child.once("exit", () => {
        if (this.child !== child) return;
        this.child = null;
        this.connection = null;
        this.onExit();
      });
      return this.connection;
    } catch (error) {
      if (this.child === child) this.stop();
      throw error;
    }
  }

  stop() {
    const child = this.child;
    this.cancelStart?.();
    this.child = null;
    this.connection = null;
    child?.kill();
  }
}

module.exports = { LocalApplication, runtimeEnvironment };
