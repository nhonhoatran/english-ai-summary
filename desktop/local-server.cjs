const fs = require("node:fs/promises");
const path = require("node:path");
const { createRequire } = require("node:module");
const { randomBytes, createHmac } = require("node:crypto");
const { initializeDatabase } = require("./database.cjs");

function signLocalSession(user, secret) {
  const payload = Buffer.from(JSON.stringify({ userId: user.id, phone: user.phone, issuedAt: Date.now() })).toString("base64url");
  return `${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`;
}

async function startLocalServer({ appDirectory, databaseDirectory, userData, settings, accessToken }) {
  // Never use the repository working directory or a user's web .env at runtime.
  for (const name of await fs.readdir(appDirectory)) {
    if (name === ".env" || name.startsWith(".env.")) throw new Error("Bộ cài chứa cấu hình ngoài phạm vi. Vui lòng cài lại ứng dụng.");
  }
  process.chdir(appDirectory);
  const { db, user, databaseUrl } = await initializeDatabase({ runtimeDirectory: databaseDirectory, userData, settings });
  const secret = randomBytes(48).toString("hex");
  Object.assign(process.env, {
    NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", ENGLISH_SUMMARY_DESKTOP: "1",
    DESKTOP_STORAGE_MODE: settings.storageMode, DATABASE_URL: databaseUrl,
    DESKTOP_DATABASE_DIR: databaseDirectory,
    DESKTOP_ACCESS_TOKEN: accessToken, AUTH_SECRET: secret,
    AI_PROVIDER: "codex-cli", APP_PASSWORD: randomBytes(24).toString("hex"),
    CODEX_CLI_PATH: "desktop-worker-required", PORT: "0", HOSTNAME: "127.0.0.1",
  });
  globalThis.prisma = db;
  const manifest = JSON.parse(await fs.readFile(path.join(appDirectory, ".next-desktop", "required-server-files.json"), "utf8"));
  process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(manifest.config);
  const appRequire = createRequire(path.join(appDirectory, "package.json"));
  appRequire("next");
  const { startServer } = appRequire("next/dist/server/lib/start-server");
  await startServer({ dir: appDirectory, isDev: false, config: manifest.config, hostname: "127.0.0.1", port: 0, allowRetry: false });
  return { port: Number(process.env.PORT), sessionToken: signLocalSession(user, secret) };
}

if (process.parentPort) {
  let started = false;
  process.parentPort.on("message", async ({ data }) => {
    if (data?.action !== "start" || started) return;
    started = true;
    try { process.parentPort.postMessage({ type: "ready", ...await startLocalServer(data) }); }
    catch (error) {
      // Database errors are sanitized by the storage layer; never forward raw URLs or driver diagnostics.
      const message = error?.safeMessage || "Không mở được dữ liệu hoặc giao diện ứng dụng. Kiểm tra Settings rồi thử lại.";
      process.parentPort.postMessage({ type: "error", message });
      process.exitCode = 1;
    }
  });
}

module.exports = { startLocalServer, signLocalSession };
