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

  it("defaults existing clients to fast and accepts each configured response mode", () => {
    expect(VoiceRequestSchema.parse(start).responseMode).toBe(VOICE_CONFIG.defaultResponseMode);
    for (const responseMode of VOICE_CONFIG.responseModes) {
      expect(VoiceRequestSchema.parse({ ...start, responseMode }).responseMode).toBe(responseMode);
    }
    for (const responseMode of ["ultra", "", null, 1, { model: "arbitrary-model" }]) {
      expect(VoiceRequestSchema.safeParse({ ...start, responseMode }).success).toBe(false);
    }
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

  it.each(VOICE_CONFIG.responseModes)("bounds %s lesson context while preserving topic and full finish history", (responseMode) => {
    const messages = Array.from({ length: start.turns }, (_, index) => [
      { role: "assistant", text: `Question ${index}` },
      { role: "user", text: `Learner answer ${index}` },
    ]);
    const request = VoiceRequestSchema.parse({ ...start, action: "finish", responseMode, messages: messages.flat() });
    const lesson = { title: "Daily habits", summary: 'Large material "quoted"\\\n'.repeat(VOICE_CONFIG.maxContextChars), grammarTheme: "Present simple" };
    const prompt = buildVoicePrompt(request, lesson, "english");
    const context = prompt.split("\n").find((line) => line.startsWith("Lesson data: "))!.slice("Lesson data: ".length);
    expect(context.length).toBeLessThanOrEqual(VOICE_CONFIG.responseProfiles[responseMode].contextChars);
    expect(JSON.parse(context)).toMatchObject({ title: lesson.title, grammarTheme: lesson.grammarTheme });
    expect(prompt).toContain(JSON.stringify(request.messages));
    expect(prompt).toContain(`below ${VOICE_CONFIG.responseProfiles[responseMode].replyTargetChars} characters`);
    expect(prompt).toContain("never cut off a word or sentence");
  });

  it.each(VOICE_CONFIG.responseModes)("keeps vocabulary, grammar and dialogue in %s context even after a long summary", (responseMode) => {
    const lesson = {
      title: "Daily habits", summary: "Summary material. ".repeat(VOICE_CONFIG.maxContextChars), grammarTheme: "Present simple",
      vocabItems: [{ term: "brush", meaning: "đánh răng", example: "I brush my teeth." }],
      grammarPoints: [{ explanation: "Use present simple for daily routines.", examples: ["I study every day.", "She studies every day."] }],
      dialogueLines: [{ speaker: "Teacher", text: "When do you brush your teeth?" }, { speaker: "Learner", text: "I brush my teeth every morning." }],
    };
    const request = VoiceRequestSchema.parse({ ...start, responseMode, action: "reply", messages: pair });
    const prompt = buildVoicePrompt(request, lesson, "english");
    const context = prompt.split("\n").find((line) => line.startsWith("Lesson data: "))!.slice("Lesson data: ".length);
    expect(context.length).toBeLessThanOrEqual(VOICE_CONFIG.responseProfiles[responseMode].contextChars);
    expect(JSON.parse(context)).toMatchObject({
      title: lesson.title, grammarTheme: lesson.grammarTheme,
      vocabItems: lesson.vocabItems, grammarPoints: lesson.grammarPoints, dialogueLines: lesson.dialogueLines,
    });
    expect(prompt).toContain(JSON.stringify(request.messages));
  });
});
