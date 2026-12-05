// Editable defaults and resource limits for voice practice; no database migration required.
export const VOICE_CONFIG = {
  levels: ["beginner", "intermediate", "advanced"],
  defaultLevel: "beginner",
  turnOptions: [5, 10, 15],
  defaultTurns: 5,
  speechRates: [0.5, 0.65, 0.75, 0.85, 1, 1.15, 1.3, 1.5],
  defaultSpeechRate: 0.85,
  speechPreviewTexts: {
    english: "Hello! Let's practice English together.",
    chinese: "你好！我们一起练习对话吧。",
  },
  responseModes: ["fast", "balanced", "detailed"],
  defaultResponseMode: "fast",
  responseProfiles: {
    fast: { label: "Nhanh", reasoningEffort: "low", contextChars: 4000, replyTargetChars: 180 },
    balanced: { label: "Cân bằng", reasoningEffort: "medium", contextChars: 8000, replyTargetChars: 320 },
    detailed: { label: "Kỹ hơn", reasoningEffort: "high", contextChars: 12000, replyTargetChars: 500 },
  },
  lessonContext: {
    sectionWeights: { title: 1, grammarTheme: 1, summary: 4, vocabItems: 5, grammarPoints: 5, dialogueLines: 4 },
    maxVocabItems: 6,
    maxGrammarPoints: 3,
    maxExamplesPerGrammarPoint: 2,
    maxDialogueLines: 6,
  },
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
export type VoiceResponseMode = typeof VOICE_CONFIG.responseModes[number];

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
