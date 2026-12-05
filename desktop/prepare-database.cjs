const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createRequire } = require("node:module");
const { spawn } = require("node:child_process");
const { createHash } = require("node:crypto");

const projectDirectory = path.resolve(__dirname, "..");
const runtimeDirectory = path.join(__dirname, "build", "database");
const providers = ["sqlite", "postgres"];

function desktopSchema(source, provider) {
  if (!providers.includes(provider)) throw new Error("Unsupported desktop database provider.");
  const generator = `generator client {\n  provider      = "prisma-client-js"\n  output        = "../../build/database/clients/${provider}"\n  binaryTargets = ["windows"]\n}`;
  let result = source.replace(/\r\n/g, "\n").replace(/^\/\/ prisma\/schema\.prisma\n/, "// Derived from prisma/schema.prisma; run prepare-database.cjs --write-schemas after model changes.\n")
    .replace(/generator client \{[^}]*\}/, generator);
  if (provider === "sqlite") {
    result = result.replace('provider = "postgresql"', 'provider = "sqlite"')
      .replace(/(examples\s+)String\[\]/, "$1Json")
      .replace(/(options\s+)String\[\]/, "$1Json");
  }
  return result;
}

async function writeSchemas() {
  const source = await fs.readFile(path.join(projectDirectory, "prisma", "schema.prisma"), "utf8");
  for (const provider of providers) {
    const directory = path.join(__dirname, "prisma", provider);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, "schema.prisma"), desktopSchema(source, provider));
  }
}

async function withCleanPrismaProject(operation) {
  const temporaryRoot = await fs.realpath(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(temporaryRoot, "english-summary-prisma-"));
  const modulesLink = path.join(directory, "node_modules");
  try {
    await fs.writeFile(path.join(directory, "package.json"), '{"private":true}\n');
    await fs.symlink(path.join(projectDirectory, "node_modules"), modulesLink, "junction");
    const prismaCli = require.resolve("prisma/build/index.js");
    const allowed = new Set(["systemroot", "windir", "path", "pathext", "temp", "tmp", "appdata", "localappdata", "lang", "lc_all"]);
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase())));
    const run = (args, databaseUrl) => new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [prismaCli, ...args], {
        cwd: directory, env: { ...inherited, DATABASE_URL: databaseUrl, CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1", PRISMA_GENERATE_SKIP_AUTOINSTALL: "1" },
        windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "", stderr = "";
      child.stdout.on("data", (chunk) => { stdout += chunk; });
      child.stderr.on("data", (chunk) => { stderr += chunk; });
      child.on("error", reject);
      child.on("close", (code) => code === 0 ? resolve(stdout) : reject(new Error(`Prisma command failed (${code}): ${stderr || stdout}`)));
    });
    return await operation({ directory, run });
  } finally {
    const ownedDirectory = await fs.realpath(directory);
    if (path.dirname(ownedDirectory) !== temporaryRoot || !path.basename(ownedDirectory).startsWith("english-summary-prisma-")) {
      throw new Error("Refusing to clean an unexpected Prisma staging directory.");
    }
    await fs.unlink(modulesLink).catch((error) => { if (error.code !== "ENOENT") throw error; });
    await fs.rm(ownedDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

async function prepareDatabase() {
  const source = await fs.readFile(path.join(projectDirectory, "prisma", "schema.prisma"), "utf8");
  await fs.mkdir(runtimeDirectory, { recursive: true });
  await withCleanPrismaProject(async ({ directory, run }) => {
    for (const provider of providers) {
      const sourceDirectory = path.join(__dirname, "prisma", provider);
      const schema = await fs.readFile(path.join(sourceDirectory, "schema.prisma"), "utf8");
      if (schema.replace(/\r\n/g, "\n") !== desktopSchema(source, provider)) {
        throw new Error(`Desktop ${provider} schema is stale. Run node desktop/prepare-database.cjs --write-schemas and create/review a migration.`);
      }
      const clientDirectory = path.join(runtimeDirectory, "clients", provider);
      const schemaPath = path.join(directory, `${provider}.prisma`);
      await fs.writeFile(schemaPath, schema.replace(/output\s*=\s*"[^"]+"/, `output = ${JSON.stringify(clientDirectory.replace(/\\/g, "/"))}`));
      const generationUrl = provider === "sqlite" ? "file:./generation-only.db" : "postgresql://unused:unused@127.0.0.1:1/generation_only";
      await run(["generate", "--schema", schemaPath], generationUrl);
      const destination = path.join(runtimeDirectory, "prisma", provider);
      await fs.mkdir(destination, { recursive: true });
      await fs.copyFile(path.join(sourceDirectory, "schema.prisma"), path.join(destination, "schema.prisma"));
      await fs.cp(path.join(sourceDirectory, "migrations"), path.join(destination, "migrations"), { recursive: true });
    }
  });
  const prismaPackage = require.resolve("prisma/package.json");
  const prisma = JSON.parse(await fs.readFile(prismaPackage, "utf8"));
  const enginesDirectory = path.dirname(createRequire(prismaPackage).resolve("@prisma/engines/package.json"));
  const engine = "schema-engine-windows.exe";
  await fs.copyFile(path.join(enginesDirectory, engine), path.join(runtimeDirectory, engine));
  await fs.copyFile(path.join(enginesDirectory, "LICENSE"), path.join(runtimeDirectory, "LICENSE"));
  const hash = createHash("sha256").update(await fs.readFile(path.join(runtimeDirectory, engine))).digest("hex");
  await fs.writeFile(path.join(runtimeDirectory, "manifest.json"), JSON.stringify({ prismaVersion: prisma.version, target: "windows-x64", schemaEngineSha256: hash }, null, 2));
  console.log(`Staged Prisma ${prisma.version} with SQLite/PostgreSQL clients and tracked migrations.`);
  return runtimeDirectory;
}

async function createInitialMigrations() {
  await withCleanPrismaProject(async ({ directory, run }) => {
    for (const provider of providers) {
      const sourceDirectory = path.join(__dirname, "prisma", provider);
      const destination = path.join(sourceDirectory, "migrations");
      try { await fs.access(destination); throw new Error(`Refusing to replace existing ${provider} migrations.`); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      const providerDirectory = path.join(directory, provider);
      await fs.mkdir(providerDirectory);
      const schemaPath = path.join(providerDirectory, "schema.prisma");
      await fs.copyFile(path.join(sourceDirectory, "schema.prisma"), schemaPath);
      if (provider === "sqlite") {
        const databaseUrl = `file:${path.join(directory, "migration-create-only.db").replace(/\\/g, "/")}`;
        console.log(await run(["migrate", "dev", "--schema", schemaPath, "--name", "desktop_init", "--create-only", "--skip-generate"], databaseUrl));
        await fs.cp(path.join(providerDirectory, "migrations"), destination, { recursive: true });
      } else {
        const generatedSql = await run(["migrate", "diff", "--from-empty", "--to-schema-datamodel", schemaPath, "--script"], "postgresql://unused:unused@127.0.0.1:1/generation_only");
        const sql = generatedSql.replace('-- CreateSchema\nCREATE SCHEMA IF NOT EXISTS "public";\n', "-- Prisma Migrate creates and selects the dedicated schema from the connection URL.\n");
        const migrationDirectory = path.join(destination, "20261205000000_desktop_init");
        await fs.mkdir(migrationDirectory, { recursive: true });
        await fs.writeFile(path.join(migrationDirectory, "migration.sql"), sql);
        await fs.writeFile(path.join(destination, "migration_lock.toml"), 'provider = "postgresql"\n');
        console.log("Generated PostgreSQL baseline SQL without connecting to PostgreSQL.");
      }
    }
  });
}

module.exports = prepareDatabase;
module.exports.desktopSchema = desktopSchema;
module.exports.writeSchemas = writeSchemas;
module.exports.withCleanPrismaProject = withCleanPrismaProject;
if (require.main === module) {
  const operation = process.argv.includes("--write-schemas") ? writeSchemas
    : process.argv.includes("--create-initial-migrations") ? createInitialMigrations : prepareDatabase;
  operation().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
