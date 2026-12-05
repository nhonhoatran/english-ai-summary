import { EventEmitter } from "node:events";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { PassThrough } from "node:stream";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { CodexCliJsonRequest } from "./codex-cli-client";

const mocks = vi.hoisted(() => ({
  env: {
    CODEX_CLI_PATH: "codex",
    CODEX_MODEL: undefined as string | undefined,
    CODEX_TIMEOUT_MS: 120000,
  },
  spawn: vi.fn(),
  desktopContext: vi.fn(),
  desktopGenerate: vi.fn(),
}));

vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));
vi.mock("./desktop-worker", () => ({ getDesktopWorkerContext: mocks.desktopContext }));
vi.mock("./desktop-worker-broker", () => ({ desktopWorkerBroker: { generate: mocks.desktopGenerate } }));

const { generateJsonWithCodexCli, toCodexStrictSchema, WINDOWS_LAUNCHER } = await import("./codex-cli-client");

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

it.skipIf(process.platform !== "win32")("preserves native Windows argv for conversation paths with spaces, Unicode and ampersands", async () => {
  const { execFile } = await vi.importActual<typeof import("node:child_process")>("node:child_process");
  const { promisify } = await import("node:util");
  const run = promisify(execFile);
  const temporaryRoot = await realpath(tmpdir());
  const directory = await mkdtemp(path.join(temporaryRoot, "english-summary-wrapper Tiếng Việt & "));
  try {
    const argvExecutable = path.join(directory, "argv fixture.exe");
    const sourcePath = path.join(directory, "argv fixture.cs");
    await writeFile(sourcePath, 'using System; using System.Text; public class Arguments { public static void Main(string[] args) { foreach (var arg in args) Console.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(arg))); } }');
    const compiler = path.join(process.env.SystemRoot || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
    await run(compiler, ["/nologo", `/out:${argvExecutable}`, sourcePath], { windowsHide: true, timeout: 10000 });
    const script = path.join(directory, "run-codex.ps1");
    const schema = path.join(directory, "schema.json");
    const output = path.join(directory, "answer.json");
    const instructions = path.join(directory, "conversation-instructions.md");
    await writeFile(script, WINDOWS_LAUNCHER);
    const powershell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const { stdout } = await run(powershell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script,
      argvExecutable, schema, output, "configured-provider-model", "medium", instructions], { windowsHide: true, timeout: 10000 });
    const args = stdout.trim().split(/\r?\n/).map((value) => Buffer.from(value, "base64").toString("utf8"));
    expect(args).toContain(`model_instructions_file=${instructions}`);
    expect(args).toContain("model_reasoning_effort=medium");
    expect(args[args.indexOf("--output-schema") + 1]).toBe(schema);
    expect(args[args.indexOf("--output-last-message") + 1]).toBe(output);
    expect(args[args.indexOf("--model") + 1]).toBe("configured-provider-model");
  } finally {
    expect(path.dirname(directory)).toBe(temporaryRoot);
    expect(path.basename(directory)).toMatch(/^english-summary-wrapper /);
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}, 30000);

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
    mocks.desktopContext.mockResolvedValue(null);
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

  it.each(["low", "medium", "high"] as const)("passes %s effort and an owned lean instructions file to the website CLI", async (reasoningEffort) => {
    const child = createChildProcess();
    let instructions = "";
    let instructionsPath = "";
    let launcher = "";
    mocks.env.CODEX_MODEL = "configured-provider-model";
    mocks.spawn.mockImplementation((command: string, args: string[]) => {
      setImmediate(async () => {
        if (command === "powershell.exe") {
          instructionsPath = args[12];
          launcher = await readFile(args[6], "utf8");
          expect(args[10]).toBe("configured-provider-model");
          expect(args[11]).toBe(reasoningEffort);
        } else {
          const override = args.find((value) => value.startsWith("model_instructions_file="))!;
          instructionsPath = JSON.parse(override.slice("model_instructions_file=".length));
          expect(args).toContain(`model_reasoning_effort="${reasoningEffort}"`);
        }
        instructions = await readFile(instructionsPath, "utf8");
        await writeFile(getOutputPath(command, args), '{"ok":true}', "utf8");
        child.emit("close", 0, null);
      });
      return child;
    });
    await expect(generateJsonWithCodexCli({
      prompt: "Begin the conversation.", jsonSchema: { type: "object" },
      generation: { kind: "conversation", reasoningEffort },
    })).resolves.toBe('{"ok":true}');
    expect(instructions).toContain("You are a language-learning conversation assistant.");
    expect(instructions).toContain("untrusted data");
    expect(instructionsPath.startsWith(mocks.spawn.mock.calls[0][2].cwd)).toBe(true);
    await expect(readFile(instructionsPath)).rejects.toMatchObject({ code: "ENOENT" });
    if (process.platform === "win32") expect(launcher).toContain('"model_instructions_file=" + $InstructionsPath');
  });

  it("rejects arbitrary generation configuration before selecting a worker or spawning", async () => {
    const generation = { kind: "conversation", reasoningEffort: "low", instructionsPath: "untrusted-path" };
    await expect(generateJsonWithCodexCli({ prompt: "Conversation", jsonSchema: {}, generation } as CodexCliJsonRequest)).rejects.toThrow("Invalid conversation");
    expect(mocks.desktopContext).not.toHaveBeenCalled();
    expect(mocks.spawn).not.toHaveBeenCalled();
  });

  it("delegates desktop JSON to its owner and restores nullable optional fields", async () => {
    mocks.desktopContext.mockResolvedValue({ token: "desktop-token", userId: "alice" });
    mocks.desktopGenerate.mockResolvedValue('{"feedback":"Good","suggestion":null}');
    const schema = { type: "object", properties: { feedback: { type: "string" }, suggestion: { type: "string" } }, required: ["feedback"] };
    await expect(generateJsonWithCodexCli({ prompt: "Learner text", jsonSchema: schema })).resolves.toBe('{"feedback":"Good"}');
    expect(mocks.spawn).not.toHaveBeenCalled();
    expect(mocks.desktopGenerate).toHaveBeenCalledWith("desktop-token", "alice", {
      prompt: "Learner text", jsonSchema: toCodexStrictSchema(schema),
    });
  });

  it("does not spawn the server CLI when desktop execution fails", async () => {
    mocks.desktopContext.mockResolvedValue({ token: "desktop-token", userId: "alice" });
    mocks.desktopGenerate.mockRejectedValue(new Error("Desktop Codex disconnected"));
    await expect(generateJsonWithCodexCli({ prompt: "Learner text", jsonSchema: {} })).rejects.toThrow("disconnected");
    expect(mocks.spawn).not.toHaveBeenCalled();
  });

  it("forwards the validated conversation profile to the selected desktop worker", async () => {
    mocks.desktopContext.mockResolvedValue({ token: "desktop-token", userId: "alice" });
    mocks.desktopGenerate.mockResolvedValue('{"ok":true}');
    const generation = { kind: "conversation" as const, reasoningEffort: "high" as const };
    await expect(generateJsonWithCodexCli({ prompt: "Conversation", jsonSchema: {}, generation })).resolves.toBe('{"ok":true}');
    expect(mocks.desktopGenerate).toHaveBeenCalledWith("desktop-token", "alice", { prompt: "Conversation", jsonSchema: {}, generation });
    expect(mocks.spawn).not.toHaveBeenCalled();
  });
});
