const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");

const desktopDirectory = path.resolve(__dirname, "../desktop");
const desktopRequire = createRequire(path.join(desktopDirectory, "package.json"));
const { _electron } = desktopRequire("playwright-core");
const packaged = process.argv.includes("--packaged");
const fixtureKey = "desktop-ui-fixture-not-a-real-key";
const token = "a".repeat(64);

async function smoke() {
  const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "english-summary-ui-smoke-"));
  const userData = path.join(temporaryDirectory, "profile");
  let application;
  let providerCalls = 0;
  let probeHeader;
  const server = http.createServer(async (request, response) => {
    if (request.url === "/v1/responses") {
      providerCalls++;
      assert.equal(request.headers.authorization, `Bearer ${fixtureKey}`);
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      assert.equal(body.model, "gpt-6.1-sol");
      assert.deepEqual(body.tools ?? [], []);
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      const message = { type: "message", id: "fixture-message", role: "assistant", status: "completed", content: [{ type: "output_text", text: '{"ok":true}', annotations: [] }] };
      for (const event of [
        { type: "response.output_item.done", output_index: 0, item: message },
        { type: "response.completed", response: { id: "fixture-response", status: "completed", output: [message], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
      ]) response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      response.end();
      return;
    }
    if (request.url.startsWith("/api/desktop-worker")) {
      response.writeHead(200, { "Content-Type": "application/json" });
      if (request.method === "POST") response.end(JSON.stringify({ token, pollIntervalMs: 1000, jobTimeoutMs: 130000 }));
      else response.end(JSON.stringify({ job: null }));
      return;
    }
    if (request.url === "/desktop-probe") {
      probeHeader = request.headers["x-desktop-worker"];
      response.end("ok");
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end("<!doctype html><title>Desktop website fixture</title><h1>Desktop fixture</h1>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const launchOptions = { timeout: 20000 };
  if (packaged) {
    launchOptions.executablePath = path.resolve(__dirname, "../release/desktop/win-unpacked/English AI Summary.exe");
    launchOptions.args = [`--user-data-dir=${userData}`];
  } else {
    const bootstrap = path.join(temporaryDirectory, "bootstrap.cjs");
    await fs.writeFile(bootstrap, `const {app}=require("electron");app.setPath("userData",${JSON.stringify(userData)});require(${JSON.stringify(path.join(desktopDirectory, "main.cjs"))});`);
    launchOptions.executablePath = desktopRequire("electron");
    launchOptions.args = [bootstrap];
  }
  try {
    application = await _electron.launch(launchOptions);
    assert.equal(path.resolve(await application.evaluate(({ app }) => app.getPath("userData"))), path.resolve(userData));
    let page = await application.firstWindow();
    await page.waitForFunction(() => !document.querySelector("#settings-fields").disabled);
    assert.equal(await page.locator("#api-key").inputValue(), "");
    assert.equal(await application.evaluate(({ safeStorage }) => safeStorage.isEncryptionAvailable() && safeStorage.decryptString(safeStorage.encryptString("fixture")) === "fixture"), true);
    await page.locator("#server-url").fill(origin);
    await page.locator("#base-url").fill(`${origin}/v1`);
    await page.locator("#api-key").fill(fixtureKey);
    await page.locator("#test-button").click();
    await page.locator("#form-message.success").waitFor({ timeout: 15000 });
    assert.equal(providerCalls, 1);
    await assert.rejects(fs.access(path.join(userData, "settings.json")));
    await page.screenshot({ path: path.resolve(__dirname, "../release/desktop/settings-verified.png"), fullPage: true });
    await page.locator("#connect-button").click();
    await new Promise((resolve) => setTimeout(resolve, 500));
    const website = application.windows().find((window) => window.url().startsWith(origin));
    assert.ok(website, "Saving settings opens the configured website");
    await website.waitForFunction(() => document.title === "Desktop website fixture");
    assert.equal(await website.evaluate(() => typeof window.desktopSetup), "undefined");
    await website.evaluate(() => fetch("/desktop-probe"));
    assert.equal(probeHeader, token);
    const saved = await fs.readFile(path.join(userData, "settings.json"), "utf8");
    assert.equal(saved.includes(fixtureKey), false);
    await application.close();
    application = await _electron.launch(launchOptions);
    page = await application.firstWindow();
    await page.waitForFunction(() => document.title === "Desktop website fixture");
    await application.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items[0].click());
    await new Promise((resolve) => setTimeout(resolve, 300));
    const settingsPage = application.windows().find((window) => window.url().endsWith("setup.html"));
    assert.ok(settingsPage);
    await settingsPage.waitForFunction(() => !document.querySelector("#settings-fields").disabled);
    const publicSettings = await settingsPage.evaluate(() => window.desktopSetup.getSettings());
    assert.equal(publicSettings.hasApiKey, true);
    assert.equal(publicSettings.apiKey, undefined);
    assert.equal(await settingsPage.locator("#api-key").inputValue(), "");
    console.log(`PASS Electron ${packaged ? "packaged" : "development"}: Settings IPC, native CLI probe, Windows encryption/reload, origin worker header, remote renderer isolation.`);
  } finally {
    await application?.close().catch(() => {});
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(temporaryDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

smoke().catch((error) => { console.error(error); process.exitCode = 1; });
