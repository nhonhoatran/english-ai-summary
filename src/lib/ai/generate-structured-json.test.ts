import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const generateContent = vi.fn();
const generateJsonWithOpenCode = vi.fn();
const isOpenCodeConfigured = vi.fn();

vi.mock("@/lib/gemini/client", () => ({
  ai: { models: { generateContent } },
  GEMINI_MODEL: "test-model",
}));

vi.mock("./opencode-client", () => ({
  generateJsonWithOpenCode: (...args: unknown[]) => generateJsonWithOpenCode(...args),
  isOpenCodeConfigured: () => isOpenCodeConfigured(),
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
    isOpenCodeConfigured.mockReturnValue(true);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns Gemini output without touching the fallback", async () => {
    generateContent.mockResolvedValue({ text: '{"ok":true}' });

    await expect(generateStructuredJson(request)).resolves.toBe('{"ok":true}');
    expect(generateJsonWithOpenCode).not.toHaveBeenCalled();
  });

  it("falls back to OpenCode when Gemini throws", async () => {
    generateContent.mockRejectedValue(new Error("429 quota exceeded"));
    generateJsonWithOpenCode.mockResolvedValue('{"from":"opencode"}');

    await expect(generateStructuredJson(request)).resolves.toBe('{"from":"opencode"}');
    expect(generateJsonWithOpenCode).toHaveBeenCalledWith({
      prompt: request.prompt,
      jsonSchema: request.jsonSchema,
    });
  });

  it("falls back when Gemini returns empty text", async () => {
    generateContent.mockResolvedValue({ text: "   " });
    generateJsonWithOpenCode.mockResolvedValue('{"from":"opencode"}');

    await expect(generateStructuredJson(request)).resolves.toBe('{"from":"opencode"}');
  });

  it("rethrows the Gemini error when no OpenCode key is configured", async () => {
    isOpenCodeConfigured.mockReturnValue(false);
    generateContent.mockRejectedValue(new Error("429 quota exceeded"));

    await expect(generateStructuredJson(request)).rejects.toThrow(
      "Gemini failed for unit-test: 429 quota exceeded"
    );
    expect(generateJsonWithOpenCode).not.toHaveBeenCalled();
  });

  it("reports both providers when the fallback also fails", async () => {
    generateContent.mockRejectedValue(new Error("gemini down"));
    generateJsonWithOpenCode.mockRejectedValue(new Error("No payment method"));

    await expect(generateStructuredJson(request)).rejects.toThrow(
      "Both providers failed for unit-test. Gemini: gemini down. OpenCode: No payment method"
    );
  });
});
