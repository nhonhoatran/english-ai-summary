import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { AI_PROVIDER: "gemini" },
  generateContent: vi.fn(),
  generateJsonWithOpenCode: vi.fn(),
  generateJsonWithCodexCli: vi.fn(),
  isOpenCodeConfigured: vi.fn(),
  desktopContext: vi.fn(),
}));

vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("./desktop-worker", () => ({ getDesktopWorkerContext: mocks.desktopContext }));

vi.mock("@/lib/gemini/client", () => ({
  getGeminiClient: () => ({ models: { generateContent: mocks.generateContent } }),
  GEMINI_MODEL: "test-model",
}));

vi.mock("./codex-cli-client", () => ({
  generateJsonWithCodexCli: (...args: unknown[]) => mocks.generateJsonWithCodexCli(...args),
}));

vi.mock("./opencode-client", () => ({
  generateJsonWithOpenCode: (...args: unknown[]) => mocks.generateJsonWithOpenCode(...args),
  isOpenCodeConfigured: () => mocks.isOpenCodeConfigured(),
}));

const { generateStructuredJson } = await import("./generate-structured-json");

const request = {
  prompt: "do the thing",
  jsonSchema: { type: "object" } as Record<string, unknown>,
  label: "unit-test",
};

describe("generateStructuredJson", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.env.AI_PROVIDER = "gemini";
    mocks.desktopContext.mockResolvedValue(null);
    mocks.isOpenCodeConfigured.mockReturnValue(true);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns Gemini output without touching the fallback", async () => {
    mocks.generateContent.mockResolvedValue({ text: '{"ok":true}' });

    await expect(generateStructuredJson(request)).resolves.toBe('{"ok":true}');
    expect(mocks.generateJsonWithOpenCode).not.toHaveBeenCalled();
    expect(mocks.generateJsonWithCodexCli).not.toHaveBeenCalled();
  });

  it("falls back to OpenCode when Gemini throws", async () => {
    mocks.generateContent.mockRejectedValue(new Error("429 quota exceeded"));
    mocks.generateJsonWithOpenCode.mockResolvedValue('{"from":"opencode"}');

    await expect(generateStructuredJson(request)).resolves.toBe('{"from":"opencode"}');
    expect(mocks.generateJsonWithOpenCode).toHaveBeenCalledWith({
      prompt: request.prompt,
      jsonSchema: request.jsonSchema,
    });
  });

  it("falls back when Gemini returns empty text", async () => {
    mocks.generateContent.mockResolvedValue({ text: "   " });
    mocks.generateJsonWithOpenCode.mockResolvedValue('{"from":"opencode"}');

    await expect(generateStructuredJson(request)).resolves.toBe('{"from":"opencode"}');
  });

  it("rethrows the Gemini error when no OpenCode key is configured", async () => {
    mocks.isOpenCodeConfigured.mockReturnValue(false);
    mocks.generateContent.mockRejectedValue(new Error("429 quota exceeded"));

    await expect(generateStructuredJson(request)).rejects.toThrow(
      "Gemini failed for unit-test: 429 quota exceeded"
    );
    expect(mocks.generateJsonWithOpenCode).not.toHaveBeenCalled();
  });

  it("reports both providers when the fallback also fails", async () => {
    mocks.generateContent.mockRejectedValue(new Error("gemini down"));
    mocks.generateJsonWithOpenCode.mockRejectedValue(new Error("No payment method"));

    await expect(generateStructuredJson(request)).rejects.toThrow(
      "Both providers failed for unit-test. Gemini: gemini down. OpenCode: No payment method"
    );
  });

  it("uses Codex CLI directly without calling API providers", async () => {
    mocks.env.AI_PROVIDER = "codex-cli";
    mocks.generateJsonWithCodexCli.mockResolvedValue('{"from":"codex"}');

    await expect(generateStructuredJson(request)).resolves.toBe('{"from":"codex"}');
    expect(mocks.generateJsonWithCodexCli).toHaveBeenCalledWith({
      prompt: request.prompt,
      jsonSchema: request.jsonSchema,
    });
    expect(mocks.generateContent).not.toHaveBeenCalled();
    expect(mocks.generateJsonWithOpenCode).not.toHaveBeenCalled();
  });

  it("does not fall back when Codex CLI fails", async () => {
    mocks.env.AI_PROVIDER = "codex-cli";
    mocks.generateJsonWithCodexCli.mockRejectedValue(new Error("Codex CLI login required"));

    await expect(generateStructuredJson(request)).rejects.toThrow("Codex CLI login required");
    expect(mocks.generateContent).not.toHaveBeenCalled();
    expect(mocks.generateJsonWithOpenCode).not.toHaveBeenCalled();
  });

  it("routes desktop requests to their CLI even when the server uses Gemini", async () => {
    mocks.desktopContext.mockResolvedValue({ token: "desktop", userId: "alice" });
    mocks.generateJsonWithCodexCli.mockResolvedValue('{"from":"desktop"}');
    await expect(generateStructuredJson(request)).resolves.toBe('{"from":"desktop"}');
    expect(mocks.generateContent).not.toHaveBeenCalled();
    expect(mocks.generateJsonWithOpenCode).not.toHaveBeenCalled();
  });

  it("never falls back to server AI when the desktop token is invalid", async () => {
    mocks.desktopContext.mockRejectedValue(new Error("Desktop Codex is disconnected"));
    await expect(generateStructuredJson(request)).rejects.toThrow("disconnected");
    expect(mocks.generateJsonWithCodexCli).not.toHaveBeenCalled();
    expect(mocks.generateContent).not.toHaveBeenCalled();
    expect(mocks.generateJsonWithOpenCode).not.toHaveBeenCalled();
  });
});
