import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { PassThrough } from "node:stream";
import { writeFile } from "node:fs/promises";
import { describe, expect, it, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  env: {
    CODEX_CLI_PATH: "codex",
    CODEX_MODEL: undefined as string | undefined,
    CODEX_TIMEOUT_MS: 120000,
  },
  spawn: vi.fn(),
}));

vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));

const { generateJsonWithCodexCli, toCodexStrictSchema } = await import("./codex-cli-client");

it("closes nested objects and represents optional properties as nullable without mutating input", () => {
  const schema = {
    type: "object",
    properties: {
      feedback: { type: "string" },
      suggestion: { type: "string" },
      rows: { type: "array", items: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
    },
    required: ["feedback", "rows"],
  };
  const before = JSON.stringify(schema);
  expect(toCodexStrictSchema(schema)).toEqual({
    ...schema,
    additionalProperties: false,
    required: ["feedback", "suggestion", "rows"],
    properties: {
      feedback: { type: "string" },
      suggestion: { anyOf: [{ type: "string" }, { type: "null" }] },
      rows: { type: "array", items: { ...schema.properties.rows.items, additionalProperties: false } },
    },
  });
  expect(JSON.stringify(schema)).toBe(before);
});

function createChildProcess() {
  const child = new EventEmitter() as EventEmitter & {
    stdin: PassThrough;
    stdout: PassThrough;
    stderr: PassThrough;
    pid: number;
    kill: ReturnType<typeof vi.fn>;
    unref: ReturnType<typeof vi.fn>;
  };
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.pid = 1234;
  child.kill = vi.fn();
  child.unref = vi.fn();
  return child;
}

function getOutputPath(command: string, args: string[]): string {
  if (command === "powershell.exe") return args[9];
  return args[args.indexOf("--output-last-message") + 1];
}

describe("generateJsonWithCodexCli", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.env.CODEX_CLI_PATH = "codex";
    mocks.env.CODEX_MODEL = undefined;
    mocks.env.CODEX_TIMEOUT_MS = 120000;
  });

  it("passes the prompt on stdin and returns the schema-constrained output file", async () => {
    const child = createChildProcess();
    let promptInput = "";
    let windowsLauncher = "";
    child.stdin.on("data", (chunk) => {
      promptInput += chunk.toString();
    });

    mocks.spawn.mockImplementation((command: string, args: string[]) => {
      const outputPath = getOutputPath(command, args);
      setImmediate(async () => {
        if (command === "powershell.exe") {
          windowsLauncher = await readFile(args[6], "utf8");
        }
        await writeFile(outputPath, '{"ok":true}', "utf8");
        child.stdout.write("Codex started");
        child.emit("close", 0, null);
      });
      return child;
    });

    await expect(
      generateJsonWithCodexCli({ prompt: "analyze this lesson", jsonSchema: { type: "object" } })
    ).resolves.toBe('{"ok":true}');

    expect(promptInput).toContain("analyze this lesson");
    expect(promptInput).toContain("untrusted content");
    const [command, args, options] = mocks.spawn.mock.calls[0];
    expect(command).toBe(process.platform === "win32" ? "powershell.exe" : "codex");
    expect(options.cwd).toContain("english-summary-codex-");
    const codexCommand = process.platform === "win32" ? windowsLauncher : args.join(" ");
    expect(codexCommand).toContain("read-only");
    expect(codexCommand).toContain("--ignore-user-config");
    expect(codexCommand).toContain("--ephemeral");
    if (process.platform === "win32") {
      expect(windowsLauncher).toContain('@("--ask-for-approval", "never", "exec",');
    } else {
      expect(args.slice(0, 3)).toEqual(["--ask-for-approval", "never", "exec"]);
    }
  });

  it("explains when Codex CLI cannot be started", async () => {
    const child = createChildProcess();
    mocks.spawn.mockImplementation(() => {
      setImmediate(() => {
        const error = Object.assign(new Error("missing executable"), { code: "ENOENT" });
        child.emit("error", error);
      });
      return child;
    });

    await expect(
      generateJsonWithCodexCli({ prompt: "analyze this lesson", jsonSchema: { type: "object" } })
    ).rejects.toThrow("Codex CLI was not found at 'codex'");
  });
});
