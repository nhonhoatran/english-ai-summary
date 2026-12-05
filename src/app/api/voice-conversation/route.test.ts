import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VOICE_CONFIG } from "@/lib/voice/conversation-config";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), access: vi.fn(), lesson: vi.fn(), codex: vi.fn() }));
vi.mock("@/lib/auth/require-auth", () => ({ requireAuth: mocks.auth }));
vi.mock("@/lib/practice/practice-access", () => ({ resolvePracticeAccess: mocks.access }));
vi.mock("@/lib/db", () => ({ db: { lesson: { findUnique: mocks.lesson } } }));
vi.mock("@/lib/ai/codex-cli-client", () => ({ generateJsonWithCodexCli: mocks.codex }));
const { POST } = await import("./route");
const payload = { lessonId: "lesson-1", action: "start", level: VOICE_CONFIG.defaultLevel, turns: VOICE_CONFIG.defaultTurns, messages: [] };
const output = { reply: "What is your morning like?", feedback: "", correction: "", hint: "I drink tea.", summary: "" };
const request = (body: unknown = payload) => new NextRequest("http://localhost/api/voice-conversation", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });

describe("POST /api/voice-conversation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ userId: "user-1" });
    mocks.access.mockResolvedValue({ targetLanguage: "english" });
    mocks.lesson.mockResolvedValue({ title: "Server lesson", summary: "Daily habits", status: "READY", vocabItems: [], grammarPoints: [], dialogueLines: [] });
    mocks.codex.mockResolvedValue(JSON.stringify(output));
  });

  it("rejects unauthenticated callers before looking up a lesson", async () => {
    mocks.auth.mockRejectedValue(new Error("Unauthorized"));
    expect((await POST(request())).status).toBe(401);
    expect(mocks.access).not.toHaveBeenCalled();
    expect(mocks.codex).not.toHaveBeenCalled();
  });

  it("rejects inaccessible lessons before loading content or calling Codex", async () => {
    mocks.access.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(403);
    expect(mocks.lesson).not.toHaveBeenCalled();
    expect(mocks.codex).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON and invalid conversation histories", async () => {
    const malformed = new NextRequest("http://localhost/api/voice-conversation", { method: "POST", body: "{" });
    expect((await POST(malformed)).status).toBe(400);
    expect((await POST(request({ ...payload, action: "reply" }))).status).toBe(400);
    expect(mocks.codex).not.toHaveBeenCalled();
  });

  it("rejects oversized input before model invocation", async () => {
    const oversized = new NextRequest("http://localhost/api/voice-conversation", { method: "POST", body: "x".repeat(VOICE_CONFIG.maxRequestBytes + 1) });
    expect((await POST(oversized)).status).toBe(413);
    expect(mocks.codex).not.toHaveBeenCalled();
  });

  it("loads server lesson context and returns validated uncached output", async () => {
    const response = await POST(request({ ...payload, lesson: { title: "Forged client lesson" } }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(output);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.access).toHaveBeenCalledWith("lesson-1", "user-1");
    const prompt = mocks.codex.mock.calls[0][0].prompt;
    expect(prompt).toContain("Server lesson");
    expect(prompt).not.toContain("Forged client lesson");
    expect(mocks.codex.mock.calls[0][0].generation).toEqual({ kind: "conversation", reasoningEffort: VOICE_CONFIG.responseProfiles.fast.reasoningEffort });
  });

  it.each(VOICE_CONFIG.responseModes)("maps validated %s response mode to server-owned generation options", async (responseMode) => {
    const response = await POST(request({
      ...payload, responseMode,
      generation: { kind: "conversation", reasoningEffort: "ultra", instructionsPath: "untrusted-path" },
    }));
    expect(response.status).toBe(200);
    expect(mocks.codex).toHaveBeenCalledWith(expect.objectContaining({
      generation: { kind: "conversation", reasoningEffort: VOICE_CONFIG.responseProfiles[responseMode].reasoningEffort },
    }));
    expect(mocks.codex.mock.calls[0][0].prompt).not.toContain("untrusted-path");
  });

  it("rejects an unknown response mode before lesson access or model work", async () => {
    expect((await POST(request({ ...payload, responseMode: "ultra" }))).status).toBe(400);
    expect(mocks.access).not.toHaveBeenCalled();
    expect(mocks.codex).not.toHaveBeenCalled();
  });

  it("rejects lessons which are not ready", async () => {
    mocks.lesson.mockResolvedValue({ status: "GENERATING" });
    expect((await POST(request())).status).toBe(409);
    expect(mocks.codex).not.toHaveBeenCalled();
  });

  it("does not expose provider diagnostics or unvalidated model output", async () => {
    mocks.codex.mockRejectedValueOnce(new Error("PRIVATE PROMPT AND TOKEN"));
    const failure = await POST(request());
    expect(failure.status).toBe(502);
    expect(JSON.stringify(await failure.json())).not.toContain("PRIVATE");
    mocks.codex.mockResolvedValueOnce(JSON.stringify({ ...output, reply: "   " }));
    expect((await POST(request())).status).toBe(502);
  });

  it("requires a nonempty summary when finishing", async () => {
    const finish = { ...payload, action: "finish", messages: [{ role: "assistant", text: "Hello?" }, { role: "user", text: "Hi." }] };
    expect((await POST(request(finish))).status).toBe(502);
    mocks.codex.mockResolvedValueOnce(JSON.stringify({ ...output, reply: "", summary: "Good use of greetings." }));
    expect((await POST(request(finish))).status).toBe(200);
  });

  it("rejects overlapping same-user requests and releases the guard after failure", async () => {
    let rejectPending!: (error: Error) => void;
    let notifyStarted!: () => void;
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    mocks.codex.mockImplementationOnce(() => {
      notifyStarted();
      return new Promise<string>((_resolve, reject) => { rejectPending = reject; });
    });
    const first = POST(request());
    await started;
    try {
      expect((await POST(request())).status).toBe(429);
      expect(mocks.codex).toHaveBeenCalledTimes(1);
    } finally {
      rejectPending(new Error("provider unavailable"));
    }
    expect((await first).status).toBe(502);
    expect((await POST(request())).status).toBe(200);
    expect(mocks.codex).toHaveBeenCalledTimes(2);
  });
});
