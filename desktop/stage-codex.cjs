const fs = require("node:fs/promises");
const path = require("node:path");
const { createRequire } = require("node:module");
const { createHash } = require("node:crypto");

async function stageCodex() {
  const cliPackage = require.resolve("@openai/codex/package.json");
  const cli = JSON.parse(await fs.readFile(cliPackage, "utf8"));
  const nativePackage = createRequire(cliPackage).resolve("@openai/codex-win32-x64/package.json");
  const native = JSON.parse(await fs.readFile(nativePackage, "utf8"));
  if (native.version !== `${cli.version}-win32-x64`) throw new Error("Codex native package version does not match the pinned CLI.");
  const source = path.join(path.dirname(nativePackage), "vendor", "x86_64-pc-windows-msvc");
  const destination = path.join(__dirname, "build", "codex");
  await fs.mkdir(path.join(destination, "bin"), { recursive: true });
  await fs.mkdir(path.join(destination, "codex-resources"), { recursive: true });
  // Stage only the CLI and Windows sandbox helpers; voice tools are not used by JSON generation.
  const files = ["bin/codex.exe", "codex-resources/codex-command-runner.exe", "codex-resources/codex-windows-sandbox-setup.exe"];
  for (const file of files) await fs.copyFile(path.join(source, file), path.join(destination, file));
  for (const file of ["LICENSE", "NOTICE"]) await fs.copyFile(path.join(__dirname, "licenses", `codex-${file}`), path.join(destination, file));
  const hash = createHash("sha256").update(await fs.readFile(path.join(destination, "bin", "codex.exe"))).digest("hex");
  await fs.writeFile(path.join(destination, "manifest.json"), JSON.stringify({ version: cli.version, target: "x86_64-pc-windows-msvc", sha256: hash, source: `https://github.com/openai/codex/tree/rust-v${cli.version}` }, null, 2));
  console.log(`Staged Codex ${cli.version} for Windows x64.`);
}

module.exports = stageCodex;
if (require.main === module) stageCodex().catch((error) => { console.error(error.message); process.exitCode = 1; });
