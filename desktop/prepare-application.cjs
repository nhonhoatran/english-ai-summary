const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const prepareDatabase = require("./prepare-database.cjs");

function runNode(script, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { ...options, windowsHide: true, stdio: "inherit" });
    child.once("error", reject);
    child.once("close", (code) => code === 0 ? resolve() : reject(new Error(`Desktop build step failed (${code}).`)));
  });
}

function allowedRuntimeFile(source) {
  const name = path.basename(source);
  return name !== ".env" && !name.startsWith(".env.") && ![".git", ".codex", ".aws"].includes(name);
}

async function auditRuntime(directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (!allowedRuntimeFile(entry.name)) throw new Error(`Private configuration found in desktop runtime: ${entry.name}`);
    if (entry.isSymbolicLink()) throw new Error(`Desktop runtime must not contain links: ${entry.name}`);
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) await auditRuntime(child);
  }
}

async function copyPortableApplication(source, destination) {
  // Windows standalone junctions point back to the build machine. Copy traced files only.
  const copyOptions = {
    recursive: true,
    filter: async (file) => allowedRuntimeFile(file) && !(await fs.lstat(file)).isSymbolicLink(),
  };
  await fs.cp(source, destination, copyOptions);
  const modulesDirectory = path.join(source, "node_modules");
  const packages = new Map();
  async function collectPackages(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === ".pnpm") continue;
      const packageDirectory = path.join(directory, entry.name);
      const candidates = entry.name.startsWith("@")
        ? (await fs.readdir(packageDirectory, { withFileTypes: true }))
          .filter((child) => child.isDirectory()).map((child) => [entry.name + "/" + child.name, path.join(packageDirectory, child.name)])
        : [[entry.name, packageDirectory]];
      for (const [name, candidate] of candidates) {
        if (packages.has(name) && packages.get(name) !== candidate) {
          throw new Error(`Desktop traced dependencies contain multiple copies of ${name}; resolve the package conflict before packaging.`);
        }
        packages.set(name, candidate);
      }
    }
  }
  await collectPackages(modulesDirectory);
  const storeDirectory = path.join(modulesDirectory, ".pnpm");
  try {
    for (const entry of await fs.readdir(storeDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      await collectPackages(path.join(storeDirectory, entry.name, "node_modules"));
    }
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  // Hoist the traced package set so every package resolves its peers without pnpm links.
  for (const [name, packageDirectory] of packages) {
    await fs.cp(packageDirectory, path.join(destination, "node_modules", name), copyOptions);
  }
  await auditRuntime(destination);
}

async function prepareApplication({ skipBuild = false, skipDatabase = false } = {}) {
  const root = path.resolve(__dirname, "..");
  if (!skipDatabase) await prepareDatabase();
  if (!skipBuild) {
    const typeEnvironmentFile = path.join(root, "next-env.d.ts");
    const previousTypeEnvironment = await fs.readFile(typeEnvironmentFile, "utf8");
    try { await runNode(require.resolve("next/dist/bin/next"), ["build", "--webpack"], {
      cwd: root,
      env: {
        ...process.env, NODE_ENV: "production", DESKTOP_BUILD: "1", ENGLISH_SUMMARY_DESKTOP: "",
        NEXT_TELEMETRY_DISABLED: "1", SKIP_ENV_VALIDATION: "1", AI_PROVIDER: "codex-cli",
        DATABASE_URL: "postgresql://build:build@127.0.0.1:1/desktop_build_only",
        AUTH_SECRET: "desktop-build-placeholder-secret-not-used-at-runtime",
        APP_PASSWORD: "desktop-build-placeholder", GEMINI_API_KEY: "", OPENCODE_API_KEY: "",
      },
    }); } finally {
      // Next rewrites this shared generated import for its distDir; keep website tooling independent.
      await fs.writeFile(typeEnvironmentFile, previousTypeEnvironment);
    }
  }
  const source = path.join(root, ".next-desktop", "standalone");
  const destination = path.join(__dirname, "build", "application");
  // Only clean this owned build directory, never application data or the repository build.
  if (path.dirname(destination) !== path.join(__dirname, "build")) throw new Error("Unexpected application staging directory.");
  await fs.rm(destination, { recursive: true, force: true });
  await copyPortableApplication(source, destination);
  await fs.cp(path.join(root, ".next-desktop", "static"), path.join(destination, ".next-desktop", "static"), { recursive: true });
  try { await fs.cp(path.join(root, "public"), path.join(destination, "public"), { recursive: true, filter: allowedRuntimeFile }); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  await auditRuntime(destination);
  console.log("Staged independent desktop application without web environment files.");
  return destination;
}

module.exports = prepareApplication;
module.exports.auditRuntime = auditRuntime;
module.exports.copyPortableApplication = copyPortableApplication;
if (require.main === module) prepareApplication({
  skipBuild: process.argv.includes("--skip-build"), skipDatabase: process.argv.includes("--skip-database"),
}).catch((error) => { console.error(error.message); process.exitCode = 1; });
