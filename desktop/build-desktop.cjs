const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { build, createTargets, Platform } = require("electron-builder");
const stageCodex = require("./stage-codex.cjs");

async function buildDesktop(buildApp = build) {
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
if (require.main === module) buildDesktop().catch((error) => { console.error(error.message); process.exitCode = 1; });
