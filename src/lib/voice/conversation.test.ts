import { describe, expect, it } from "vitest";
import { VoiceRequestSchema, VoiceResponseSchema, buildVoicePrompt } from "./conversation";
import { VOICE_CONFIG } from "./conversation-config";

const start = { lessonId: "lesson-1", action: "start", level: VOICE_CONFIG.defaultLevel, turns: VOICE_CONFIG.defaultTurns, messages: [] };
const pair = [{ role: "assistant", text: "What do you do?" }, { role: "user", text: "I study English." }];

describe("voice conversation contract", () => {
  it("accepts start, alternating replies and an early finish", () => {
    expect(VoiceRequestSchema.safeParse(start).success).toBe(true);
    expect(VoiceRequestSchema.safeParse({ ...start, action: "reply", messages: pair }).success).toBe(true);
    expect(VoiceRequestSchema.safeParse({ ...start, action: "finish", messages: pair }).success).toBe(true);
  });

  it.each([
    { action: "start", messages: pair },
    { action: "reply", messages: [] },
    { action: "reply", messages: [pair[0]] },
    { action: "reply", messages: [pair[1], pair[0]] },
    { action: "finish", messages: [pair[0]] },
    { action: "reply", messages: [...pair, pair[1]] },
  ])("rejects an invalid turn sequence: %j", (override) => {
    expect(VoiceRequestSchema.safeParse({ ...start, ...override }).success).toBe(false);
  });

  it("enforces configured limits on nested messages and turn counts", () => {
    expect(VoiceRequestSchema.safeParse({ ...start, action: "reply", messages: [pair[0], { ...pair[1], text: "x".repeat(VOICE_CONFIG.maxMessageChars + 1) }] }).success).toBe(false);
    expect(VoiceRequestSchema.safeParse({ ...start, turns: -1 }).success).toBe(false);
    expect(VoiceRequestSchema.safeParse({ ...start, action: "reply", messages: Array.from({ length: start.turns + 1 }, () => pair).flat() }).success).toBe(false);
    expect(VoiceRequestSchema.safeParse({ ...start, action: "reply", messages: [pair[0], { ...pair[1], text: "   " }] }).success).toBe(false);
  });

  it("requires all output fields and bounds long model responses", () => {
    const response = { reply: "Hello!", feedback: "", correction: "", hint: "Hi!", summary: "" };
    expect(VoiceResponseSchema.safeParse(response).success).toBe(true);
    expect(VoiceResponseSchema.safeParse({ ...response, reply: "x".repeat(VOICE_CONFIG.maxReplyChars + 1) }).success).toBe(false);
    expect(VoiceResponseSchema.safeParse({ reply: "Hello!" }).success).toBe(false);
  });

  it("grounds the prompt in supplied lesson and marks learner text untrusted", () => {
    const request = VoiceRequestSchema.parse({ ...start, action: "reply", messages: pair });
    const prompt = buildVoicePrompt(request, { title: "Daily habits", vocab: ["study"] }, "chinese");
    expect(prompt).toContain("Daily habits");
    expect(prompt).toContain("I study English.");
    expect(prompt).toContain("untrusted data");
    expect(prompt).toContain("Mandarin Chinese");
    expect(prompt).toContain("Never grade pronunciation");
  });
});
