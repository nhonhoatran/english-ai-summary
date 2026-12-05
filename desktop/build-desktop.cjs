const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { build, createTargets, Platform } = require("electron-builder");
const stageCodex = require("./stage-codex.cjs");
const prepareApplication = require("./prepare-application.cjs");

async function resourceFiles(directory, relative = "") {
  const files = [];
  for (const entry of await fs.readdir(path.join(directory, relative), { withFileTypes: true })) {
    const filename = path.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...await resourceFiles(directory, filename));
    else files.push([filename, (await fs.stat(path.join(directory, filename))).size]);
  }
  return files.sort(([left], [right]) => left.localeCompare(right));
}

async function copyApplicationResources({ appOutDir }, source = path.join(__dirname, "build", "application")) {
  if (typeof appOutDir !== "string" || !appOutDir) throw new Error("Missing desktop package output directory.");
  await prepareApplication.auditRuntime(source);
  const outputDirectory = path.resolve(appOutDir);
  const destination = path.join(outputDirectory, "resources", "application");
  if (path.relative(outputDirectory, destination) !== path.join("resources", "application")) {
    throw new Error("Unexpected desktop application resource directory.");
  }
  const expectedFiles = await resourceFiles(source);
  // electron-builder's extraResources filter omits a source's root node_modules directory.
  // Copy the audited standalone tree after packing so its traced dependencies stay intact.
  await fs.cp(source, destination, { recursive: true });
  await prepareApplication.auditRuntime(destination);
  const packagedFiles = await resourceFiles(destination);
  if (JSON.stringify(expectedFiles) !== JSON.stringify(packagedFiles)) {
    throw new Error("Packaged application files differ from the audited desktop stage.");
  }
  const appRequire = createRequire(path.join(destination, "package.json"));
  const modulesDirectory = path.join(destination, "node_modules");
  for (const dependency of ["next", "next/dist/server/lib/start-server", "@swc/helpers/_/_interop_require_default"]) {
    const resolved = await fs.realpath(appRequire.resolve(dependency));
    const relative = path.relative(modulesDirectory, resolved);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(`Packaged dependency resolves outside its runtime: ${dependency}`);
    }
  }
}

async function buildDesktop(buildApp = build, { prepared = false } = {}) {
  if (prepared) {
    await prepareApplication.auditRuntime(path.join(__dirname, "build", "application"));
    await prepareApplication.auditRuntime(path.join(__dirname, "build", "database"));
    await fs.access(path.join(__dirname, "build", "application", ".next-desktop", "BUILD_ID"));
    await fs.access(path.join(__dirname, "build", "database", "manifest.json"));
  } else await prepareApplication();
  const desktopDirectory = __dirname;
  const metadata = JSON.parse(await fs.readFile(path.join(desktopDirectory, "package.json"), "utf8"));
  const runtimeFiles = metadata.build.files;
  if (!Array.isArray(runtimeFiles) || !runtimeFiles.includes("package.json") || !runtimeFiles.includes(metadata.main) ||
      runtimeFiles.some((file) => typeof file !== "string" || path.basename(file) !== file ||
        /[*?\[\]{}!]/.test(file) || !/\.(?:cjs|js|html|css|json)$/.test(file))) {
    throw new Error("Desktop build.files must list exact runtime filenames without paths or glob patterns.");
  }
  const electronVersion = metadata.devDependencies.electron;
  if (!/^\d+\.\d+\.\d+$/.test(electronVersion)) throw new Error("Desktop Electron version must be pinned.");

  // Keep dependency collection outside the pnpm workspace, including its traversal fallback.
  const temporaryRoot = await fs.realpath(os.tmpdir());
  const stagingDirectory = await fs.mkdtemp(path.join(temporaryRoot, "english-summary-desktop-build-"));
  try {
    for (const filename of runtimeFiles) {
      if (filename === "package.json") continue;
      const source = path.join(desktopDirectory, filename);
      if (!(await fs.lstat(source)).isFile()) throw new Error(`Desktop runtime file must be a regular file: ${filename}`);
      await fs.copyFile(source, path.join(stagingDirectory, filename));
    }
    const appMetadata = Object.fromEntries(
      ["name", "version", "private", "description", "main", "author", "license", "type"]
        .filter((key) => metadata[key] !== undefined)
        .map((key) => [key, metadata[key]])
    );
    await fs.writeFile(path.join(stagingDirectory, "package.json"), JSON.stringify(appMetadata, null, 2));

    return await buildApp({
      projectDir: stagingDirectory,
      targets: createTargets([Platform.WINDOWS], "nsis", "x64"),
      publish: "never",
      config: {
        ...metadata.build,
        extends: null,
        electronVersion,
        npmRebuild: false,
        nodeGypRebuild: false,
        beforePack: stageCodex,
        afterPack: copyApplicationResources,
        directories: {
          ...metadata.build.directories,
          app: stagingDirectory,
          output: path.resolve(desktopDirectory, metadata.build.directories.output),
          buildResources: path.resolve(desktopDirectory, metadata.build.directories.buildResources),
        },
        extraResources: metadata.build.extraResources.map((resource) => ({
          ...resource,
          from: path.resolve(desktopDirectory, resource.from),
        })),
      },
    });
  } finally {
    const ownedDirectory = path.resolve(stagingDirectory);
    if (path.dirname(ownedDirectory) !== temporaryRoot || !path.basename(ownedDirectory).startsWith("english-summary-desktop-build-")) {
      throw new Error("Refusing to clean an unexpected desktop build staging directory.");
    }
    await fs.rm(ownedDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

module.exports = buildDesktop;
module.exports.copyApplicationResources = copyApplicationResources;
if (require.main === module) buildDesktop(build, { prepared: process.argv.includes("--prepared") }).catch((error) => { console.error(error.message); process.exitCode = 1; });
