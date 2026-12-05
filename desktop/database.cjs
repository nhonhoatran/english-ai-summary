const fs = require("node:fs/promises");
const path = require("node:path");
const { createRequire } = require("node:module");
const { spawn } = require("node:child_process");
const { normalizeDatabaseUrl, databaseTarget } = require("./settings.cjs");

// This identifies the single personal workspace inside a dedicated desktop database.
const PERSONAL_PROFILE_PHONE = "desktop-personal";
const MIGRATION_TIMEOUT_MS = 60000;
const MAX_ENGINE_OUTPUT_BYTES = 2 * 1024 * 1024;

function databaseError(message) {
  const error = new Error(message);
  error.safeMessage = message;
  return error;
}

function providerFor(storageMode) {
  if (storageMode === "local") return "sqlite";
  if (storageMode === "postgres") return "postgres";
  throw new Error("Chọn lưu dữ liệu trên máy hoặc PostgreSQL.");
}

function createDatabase({ runtimeDirectory, storageMode, databaseUrl }) {
  const provider = providerFor(storageMode);
  if (typeof databaseUrl !== "string" || !databaseUrl) throw new Error("Thiếu địa chỉ dữ liệu ứng dụng.");
  const target = provider === "postgres" ? normalizeDatabaseUrl(databaseUrl) : databaseUrl;
  if (provider === "sqlite" && !target.startsWith("file:")) throw new Error("Địa chỉ dữ liệu local không hợp lệ.");
  const clientPath = path.join(runtimeDirectory, "clients", provider, "index.js");
  const { PrismaClient } = createRequire(clientPath)(clientPath);
  return new PrismaClient({ datasources: { db: { url: target } }, errorFormat: "minimal" });
}

function localDatabaseUrl(filename) {
  // Prisma's native SQLite connector expects a file path, not a file:// URL on Windows.
  return `file:${path.resolve(filename).replace(/\\/g, "/")}`;
}

function engineEnvironment(databaseUrl) {
  const allowed = new Set(["systemroot", "windir", "temp", "tmp", "lang", "lc_all"]);
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase())));
  return { ...inherited, DATABASE_URL: databaseUrl, RUST_LOG: "error" };
}

function probeDatabaseUrl(databaseUrl, timeoutMs) {
  const bounded = new URL(databaseUrl);
  const seconds = Math.ceil(Math.max(1000, Math.min(Number(timeoutMs) || 10000, 30000)) / 1000);
  for (const option of ["connect_timeout", "pool_timeout", "socket_timeout"]) bounded.searchParams.set(option, String(seconds));
  return bounded.toString();
}

async function migrationList(directory) {
  const lockfile = { path: "migration_lock.toml", content: await fs.readFile(path.join(directory, "migration_lock.toml"), "utf8") };
  const entries = (await fs.readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory()).sort((left, right) => left.name.localeCompare(right.name));
  if (!entries.length) throw new Error("Thiếu migration dữ liệu trong bộ cài.");
  const migrationDirectories = [];
  for (const entry of entries) {
    if (!/^[a-zA-Z0-9_-]+$/.test(entry.name)) throw new Error("Migration dữ liệu trong bộ cài không hợp lệ.");
    migrationDirectories.push({
      path: entry.name,
      migrationFile: { path: "migration.sql", content: { tag: "ok", value: await fs.readFile(path.join(directory, entry.name, "migration.sql"), "utf8") } },
    });
  }
  return { baseDir: directory, lockfile, migrationDirectories, shadowDbInitScript: "" };
}

async function applyMigrations({ runtimeDirectory, storageMode, databaseUrl }) {
  const provider = providerFor(storageMode);
  const schemaDirectory = path.join(runtimeDirectory, "prisma", provider);
  const migrationsList = await migrationList(path.join(schemaDirectory, "migrations"));
  const executable = path.join(runtimeDirectory, "schema-engine-windows.exe");
  await fs.access(executable);
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ["--datamodels", path.join(schemaDirectory, "schema.prisma")], {
      cwd: schemaDirectory, env: engineEnvironment(databaseUrl), windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
    });
    let completion;
    let buffer = "";
    let outputBytes = 0;
    const finish = (error, result) => {
      if (completion) return;
      completion = { error, result };
      child.stdin.end();
      child.kill();
    };
    const failure = () => finish(new Error("Không áp dụng được migration dữ liệu. Kiểm tra kết nối và quyền tạo schema/bảng của PostgreSQL."));
    const timer = setTimeout(failure, MIGRATION_TIMEOUT_MS);
    child.on("error", failure);
    child.stdin.on("error", () => { if (!completion) failure(); });
    // Engine diagnostics may include database credentials; never log or persist them.
    child.stderr.on("data", () => {});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (completion) return;
      outputBytes += Buffer.byteLength(chunk);
      if (outputBytes > MAX_ENGINE_OUTPUT_BYTES) { failure(); return; }
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (!line) continue;
        let message;
        try { message = JSON.parse(line); } catch { failure(); return; }
        if (message.method === "print" && message.id !== undefined) {
          child.stdin.write(`${JSON.stringify({ id: message.id, jsonrpc: "2.0", result: {} })}\n`);
        } else if (message.id === 1) {
          if (message.error) failure();
          else finish(null, message.result);
          return;
        }
      }
    });
    child.on("close", () => {
      clearTimeout(timer);
      if (completion && !completion.error) resolve(completion.result);
      else reject(completion?.error ?? new Error("Tiến trình chuẩn bị dữ liệu đã dừng. Mở lại ứng dụng để thử lại."));
    });
    child.stdin.write(`${JSON.stringify({
      id: 1, jsonrpc: "2.0", method: "applyMigrations",
      params: { migrationsList, filters: { externalTables: [], externalEnums: [] } },
    })}\n`);
  });
}

async function initializeDatabase({ runtimeDirectory, userData, settings }) {
  const storageMode = settings.storageMode ?? "local";
  const provider = providerFor(storageMode);
  let databaseUrl;
  if (provider === "sqlite") {
    const directory = path.join(userData, "data");
    await fs.mkdir(directory, { recursive: true });
    databaseUrl = localDatabaseUrl(path.join(directory, "lessons.db"));
    // Create only the file; all schema changes are applied from tracked migrations below.
    await (await fs.open(path.join(directory, "lessons.db"), "a")).close();
  } else {
    databaseUrl = normalizeDatabaseUrl(settings.databaseUrl ?? "");
    if (!databaseUrl) throw new Error("Nhập URL PostgreSQL trước khi tiếp tục.");
  }
  let db;
  try {
    await applyMigrations({ runtimeDirectory, storageMode, databaseUrl });
    db = createDatabase({ runtimeDirectory, storageMode, databaseUrl });
    await db.$connect();
    const user = await db.user.upsert({
      where: { phone: PERSONAL_PROFILE_PHONE }, create: { phone: PERSONAL_PROFILE_PHONE }, update: {},
      select: { id: true, phone: true },
    });
    return { db, user, databaseUrl };
  } catch {
    await db?.$disconnect().catch(() => {});
    throw databaseError(provider === "postgres"
      ? "Không mở được dữ liệu PostgreSQL. Kiểm tra URL, kết nối, SSL và quyền tạo schema/bảng; dữ liệu local chưa được sử dụng thay thế."
      : "Không mở được dữ liệu trên máy. Kiểm tra quyền ghi thư mục dữ liệu hoặc cài lại ứng dụng rồi thử lại.");
  }
}

async function testDatabase({ runtimeDirectory, settings }) {
  if (settings.storageMode !== "postgres") throw new Error("Chọn PostgreSQL và nhập URL để kiểm tra kết nối.");
  const databaseUrl = normalizeDatabaseUrl(settings.databaseUrl ?? "");
  if (!databaseUrl) throw new Error("Nhập URL PostgreSQL trước khi tiếp tục.");
  let db;
  try {
    db = createDatabase({ runtimeDirectory, storageMode: "postgres", databaseUrl: probeDatabaseUrl(databaseUrl, settings.timeoutMs) });
    await db.$connect();
    await db.$queryRawUnsafe("SELECT 1");
    return { ok: true, databaseTarget: databaseTarget(databaseUrl) };
  } catch {
    throw databaseError("Không kết nối được PostgreSQL. Kiểm tra URL, kết nối mạng và cấu hình SSL.");
  } finally {
    await db?.$disconnect().catch(() => {});
  }
}

module.exports = { PERSONAL_PROFILE_PHONE, createDatabase, localDatabaseUrl, initializeDatabase, testDatabase, applyMigrations, engineEnvironment, probeDatabaseUrl };
