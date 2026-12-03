import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { AI_PROVIDER: "codex-cli" },
  generateStructuredJson: vi.fn(),
}));

vi.mock("@/lib/env", () => ({ env: mocks.env }));
vi.mock("@/lib/ai/generate-structured-json", () => ({
  generateStructuredJson: (...args: unknown[]) => mocks.generateStructuredJson(...args),
}));

const { executeTwoCallStrategy } = await import("./strategy-two-call");

describe("executeTwoCallStrategy", () => {
  it("requires captions in Codex CLI mode instead of inventing a video transcript", async () => {
    await expect(
      executeTwoCallStrategy({ kind: "video-only", youtubeUrl: "https://youtube.com/watch?v=test" })
    ).rejects.toThrow("Codex CLI mode requires captions");

    expect(mocks.generateStructuredJson).not.toHaveBeenCalled();
  });
});
