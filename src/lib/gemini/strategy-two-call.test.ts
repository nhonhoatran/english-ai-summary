import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { AI_PROVIDER: "codex-cli" },
  generateStructuredJson: vi.fn(),
  desktopContext: vi.fn(),
}));

vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/ai/desktop-worker", () => ({ getDesktopWorkerContext: mocks.desktopContext }));
vi.mock("@/lib/ai/generate-structured-json", () => ({
  generateStructuredJson: (...args: unknown[]) => mocks.generateStructuredJson(...args),
}));

const { executeTwoCallStrategy } = await import("./strategy-two-call");

describe("executeTwoCallStrategy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.env.AI_PROVIDER = "codex-cli";
    mocks.desktopContext.mockResolvedValue(null);
  });
  it("requires captions in Codex CLI mode instead of inventing a video transcript", async () => {
    await expect(
      executeTwoCallStrategy({ kind: "video-only", youtubeUrl: "https://youtube.com/watch?v=test" })
    ).rejects.toThrow("Codex CLI mode requires captions");

    expect(mocks.generateStructuredJson).not.toHaveBeenCalled();
  });

  it("also requires captions for desktop CLI when the server provider is Gemini", async () => {
    mocks.env.AI_PROVIDER = "gemini";
    mocks.desktopContext.mockResolvedValue({ token: "desktop", userId: "alice" });
    await expect(
      executeTwoCallStrategy({ kind: "video-only", youtubeUrl: "https://youtube.com/watch?v=test" })
    ).rejects.toThrow("Codex CLI mode requires captions");
    expect(mocks.generateStructuredJson).not.toHaveBeenCalled();
  });
});
