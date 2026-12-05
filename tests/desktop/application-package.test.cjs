const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { copyPortableApplication, auditRuntime } = require("../../desktop/prepare-application.cjs");

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "english-summary-portable-package-test-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  const source = path.join(directory, "standalone");
  const destination = path.join(directory, "application");
  await fs.mkdir(path.join(source, "node_modules"), { recursive: true });
  await fs.writeFile(path.join(source, "package.json"), '{"private":true}\n');
  return { directory, source, destination };
}

async function writePackage(directory, name, version, contents) {
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, "package.json"), JSON.stringify({ name, version, main: "index.js" }));
  await fs.writeFile(path.join(directory, "index.js"), contents);
}

async function regularFilesOnly(directory) {
  const files = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const child = path.join(directory, entry.name);
    assert.equal(entry.isSymbolicLink(), false, `${child} must not be a symlink/junction`);
    if (entry.isDirectory()) files.push(...await regularFilesOnly(child));
    else { assert.equal(entry.isFile(), true); files.push(child); }
  }
  return files;
}

async function runFrom(directory, script) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], {
      cwd: directory, env: { SystemRoot: process.env.SystemRoot, NODE_ENV: "production" },
      windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "", stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr || `Runtime exited ${code}`)));
  });
}

test("traced pnpm packages keep scoped dependencies and Prisma generated data after moving away from the build machine", async (t) => {
  const { directory, source, destination } = await fixture(t);
  const store = path.join(source, "node_modules", ".pnpm");
  const nextModules = path.join(store, "next-fixture@1.0.0", "node_modules");
  const nextPackage = path.join(nextModules, "next-fixture");
  const helper = path.join(store, "@fixture+helpers@1.0.0", "node_modules", "@fixture", "helpers");
  const prismaModules = path.join(store, "@prisma+client@1.0.0", "node_modules");
  await writePackage(helper, "@fixture/helpers", "1.0.0", 'module.exports="portable-helper";\n');
  await writePackage(nextPackage, "next-fixture", "1.0.0", 'module.exports=require("@fixture/helpers");\n');
  await fs.mkdir(path.join(nextModules, "@fixture"), { recursive: true });
  await fs.symlink(helper, path.join(nextModules, "@fixture", "helpers"), "junction");
  await fs.symlink(nextPackage, path.join(source, "node_modules", "next-fixture"), "junction");
  await writePackage(path.join(prismaModules, "@prisma", "client"), "@prisma/client", "1.0.0", 'module.exports=require(".prisma/client/default");\n');
  const generatedDirectory = path.join(prismaModules, ".prisma", "client");
  await fs.mkdir(generatedDirectory, { recursive: true });
  await fs.writeFile(path.join(generatedDirectory, "default.js"), 'module.exports="portable-generated-client";\n');
  await fs.writeFile(path.join(source, "server.cjs"), 'console.log(JSON.stringify({helper:require("next-fixture"),client:require("@prisma/client")}));\n');
  await fs.writeFile(path.join(source, ".env"), "PRIVATE_TOKEN=fixture-secret-never-package\n");
  await fs.writeFile(path.join(nextPackage, ".env.production"), "PRIVATE_TOKEN=fixture-secret-never-package\n");
  await fs.mkdir(path.join(source, ".codex"));
  await fs.writeFile(path.join(source, ".codex", "auth.json"), '{"token":"fixture-secret-never-package"}');

  await copyPortableApplication(source, destination);
  const files = await regularFilesOnly(destination);
  for (const file of files) {
    const contents = await fs.readFile(file, "utf8");
    assert.equal(contents.includes("fixture-secret-never-package"), false);
  }
  assert.equal(files.some((file) => file === path.join(destination, "node_modules", "@fixture", "helpers", "index.js")), true);
  await fs.rm(source, { recursive: true, force: true });
  const moved = path.join(directory, "Ứng dụng di chuyển", "resources", "application");
  await fs.mkdir(path.dirname(moved), { recursive: true });
  await fs.rename(destination, moved);
  const output = JSON.parse(await runFrom(directory, path.join(moved, "server.cjs")));
  assert.deepEqual(output, { helper: "portable-helper", client: "portable-generated-client" });
  await auditRuntime(moved);
});

test("conflicting traced package copies fail packaging instead of choosing an arbitrary version", async (t) => {
  const { source, destination } = await fixture(t);
  for (const version of ["1.0.0", "2.0.0"]) {
    await writePackage(path.join(source, "node_modules", ".pnpm", `fixture-conflict@${version}`, "node_modules", "fixture-conflict"), "fixture-conflict", version, `module.exports=${JSON.stringify(version)};\n`);
  }
  await assert.rejects(copyPortableApplication(source, destination), /multiple copies of fixture-conflict/);
});

test("runtime audit rejects private configuration directories and links to the build machine", async (t) => {
  const { directory, destination } = await fixture(t);
  await fs.mkdir(destination);
  for (const name of [".env", ".env.production", ".git", ".codex", ".aws"]) {
    const file = path.join(destination, name);
    await fs.writeFile(file, "fixture-only");
    await assert.rejects(auditRuntime(destination), /Private configuration/);
    await fs.unlink(file);
  }
  const external = path.join(directory, "external-source");
  await fs.mkdir(external);
  await fs.writeFile(path.join(external, "fixture.cjs"), "module.exports=true;");
  await fs.symlink(external, path.join(destination, "accidental-build-link"), "junction");
  await assert.rejects(auditRuntime(destination), /must not contain links/);
});
