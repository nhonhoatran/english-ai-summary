import { generateJsonWithCodexCli } from "../src/lib/ai/codex-cli-client";
import { VOICE_CONFIG, type VoiceMessage } from "../src/lib/voice/conversation-config";
import { VoiceRequestSchema, VoiceResponseSchema, VOICE_RESPONSE_JSON_SCHEMA, buildVoicePrompt } from "../src/lib/voice/conversation";

// Synthetic content only: this probe does not read or write the lesson database.
async function main() {
  const lesson = {
    title: "Daily habits",
    summary: "Talk about listening to English every day and improving gradually.",
    grammarTheme: "Present simple and first conditional",
    vocabItems: [{ term: "improve", meaning: "cải thiện", example: "If you listen every day, your English will improve." }],
  };
  let messages: VoiceMessage[] = [];
  for (const action of ["start", "reply", "finish"] as const) {
    if (action === "reply") messages.push({ role: "user", text: "I listens English every day." });
    const request = VoiceRequestSchema.parse({
      lessonId: "synthetic-probe", action, level: VOICE_CONFIG.defaultLevel,
      turns: VOICE_CONFIG.defaultTurns, messages,
    });
    const started = performance.now();
    const output = await generateJsonWithCodexCli({
      prompt: buildVoicePrompt(request, lesson, "english"), jsonSchema: VOICE_RESPONSE_JSON_SCHEMA,
    });
    const result = VoiceResponseSchema.parse(JSON.parse(output));
    if (action === "finish" ? !result.summary.trim() : !result.reply.trim()) throw new Error("Empty voice response");
    console.log(JSON.stringify({ action, elapsedMs: Math.round(performance.now() - started), result }));
    if (action !== "finish") messages = [...messages, { role: "assistant", text: result.reply }];
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
