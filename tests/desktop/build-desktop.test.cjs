const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const buildDesktop = require("../../desktop/build-desktop.cjs");
const { copyApplicationResources } = buildDesktop;

async function fixture(t) {
  const temporaryRoot = await fs.realpath(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(temporaryRoot, "english-summary-package-test-"));
  t.after(async () => {
    if (path.dirname(directory) !== temporaryRoot || !path.basename(directory).startsWith("english-summary-package-test-")) {
      throw new Error("Refusing to clean an unexpected package fixture directory.");
    }
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });
  const source = path.join(directory, "source");
  for (const [filename, content] of [
    ["package.json", '{"private":true}'],
    ["node_modules/next/package.json", '{"name":"next","main":"index.js"}'],
    ["node_modules/next/index.js", 'module.exports = require("@swc/helpers/_/_interop_require_default");'],
    ["node_modules/next/dist/server/lib/start-server.js", 'module.exports = { startServer() {} };'],
    ["node_modules/@swc/helpers/package.json", '{"name":"@swc/helpers"}'],
    ["node_modules/@swc/helpers/_/_interop_require_default.js", 'module.exports = "portable-helper";'],
  ]) {
    const target = path.join(source, filename);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  }
  return { directory, source, appOutDir: path.join(directory, "Bản cài độc lập") };
}

test("the actual packaging hook preserves standalone dependencies outside the repository", async (t) => {
  const { source, appOutDir } = await fixture(t);
  let hookCalled = false;
  await buildDesktop(async ({ config }) => {
    assert.equal(config.afterPack, copyApplicationResources);
    const application = path.join(appOutDir, "resources", "application");
    await fs.mkdir(application, { recursive: true });
    // Simulate electron-builder's extraResources filter copying everything except root node_modules.
    await fs.copyFile(path.join(source, "package.json"), path.join(application, "package.json"));
    await assert.rejects(fs.access(path.join(application, "node_modules")), { code: "ENOENT" });
    await config.afterPack({ appOutDir }, source);
    await fs.rm(source, { recursive: true, force: true });
    assert.equal(createRequire(path.join(application, "package.json"))("next"), "portable-helper");
    hookCalled = true;
    return ["fixture-installer"];
  }, { prepared: true });
  assert.equal(hookCalled, true);
});

test("packaging rejects private configuration before copying application resources", async (t) => {
  const { source, appOutDir } = await fixture(t);
  await fs.writeFile(path.join(source, ".env.local"), "FIXTURE_SECRET=must-not-be-packaged");
  await assert.rejects(copyApplicationResources({ appOutDir }, source), /Private configuration/);
  await assert.rejects(fs.access(appOutDir), { code: "ENOENT" });
});

test("packaging refuses unexpected extra files in the final runtime", async (t) => {
  const { source, appOutDir } = await fixture(t);
  const application = path.join(appOutDir, "resources", "application");
  await fs.mkdir(application, { recursive: true });
  await fs.writeFile(path.join(application, "unexpected-previous-runtime.js"), "stale");
  await assert.rejects(copyApplicationResources({ appOutDir }, source), /differ from the audited desktop stage/);
});
