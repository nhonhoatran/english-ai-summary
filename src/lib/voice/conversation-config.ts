// Editable defaults and resource limits for voice practice; no database migration required.
export const VOICE_CONFIG = {
  levels: ["beginner", "intermediate", "advanced"],
  defaultLevel: "beginner",
  turnOptions: [5, 10, 15],
  defaultTurns: 5,
  speechRates: [0.75, 1, 1.15],
  defaultSpeechRate: 1,
  maxMessages: 32,
  maxMessageChars: 1200,
  maxContextChars: 12000,
  maxReplyChars: 600,
  maxFeedbackChars: 1000,
  maxSummaryChars: 3000,
  maxRequestBytes: 100000,
  recognitionLocales: { english: "en-US", chinese: "zh-CN" },
} as const;

export type VoiceLanguage = keyof typeof VOICE_CONFIG.recognitionLocales;

export interface VoiceMessage {
  role: "assistant" | "user";
  text: string;
  feedback?: string;
  correction?: string;
}

export interface VoiceResponse {
  reply: string;
  feedback: string;
  correction: string;
  hint: string;
  summary: string;
}
