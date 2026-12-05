import { generateStructuredJson } from "@/lib/ai/generate-structured-json";
import {
  lessonAnalysisSchema,
  transcriptSchema,
  getLessonAnalysisJsonSchema,
  getTranscriptJsonSchema,
  LessonAnalysis,
  TranscriptSegment,
} from "./lesson-schemas";
import { buildTranscriptionPrompt } from "./prompt-transcription";
import {
  buildLessonAnalysisPrompt,
  formatTranscriptForPrompt,
  LessonAnalysisOptions,
} from "./prompt-lesson-analysis";
import { env } from "@/lib/env";
import { getDesktopWorkerContext } from "@/lib/ai/desktop-worker";

export type StrategyInput =
  | { kind: "with-captions"; youtubeUrl: string; transcript: TranscriptSegment[] }
  | { kind: "video-only"; youtubeUrl: string };

export interface StrategyResult {
  transcript: TranscriptSegment[];
  analysis: LessonAnalysis;
}

/**
 * Strategy Two-Call:
 * - If video-only: Call 1 transcribes video -> JSON transcript segments.
 *   Call 2 performs elllo lesson analysis from the transcript text.
 * - If with-captions: Uses supplied transcript, performs Call 2 text-only analysis.
 */
export async function executeTwoCallStrategy(
  input: StrategyInput,
  options?: LessonAnalysisOptions
): Promise<StrategyResult> {
  let transcript: TranscriptSegment[];

  if (input.kind === "with-captions") {
    transcript = input.transcript;
  } else {
    if (env.AI_PROVIDER === "codex-cli" || await getDesktopWorkerContext()) {
      throw new Error("Codex CLI mode requires captions; video-only transcription is unavailable.");
    }

    // Call 1: Transcribe video
    const transcriptionPrompt = buildTranscriptionPrompt();
    const rawTranscriptJson = await generateStructuredJson({
      prompt: transcriptionPrompt,
      jsonSchema: getTranscriptJsonSchema(),
      label: "video-transcription",
    });

    const parsedTranscript = JSON.parse(rawTranscriptJson);
    transcript = transcriptSchema.parse(parsedTranscript);
  }

  // Call 2: Text-only lesson analysis
  const formattedTranscript = formatTranscriptForPrompt(transcript);
  const analysisPrompt = buildLessonAnalysisPrompt(formattedTranscript, options);

  const rawAnalysisJson = await generateStructuredJson({
    prompt: analysisPrompt,
    jsonSchema: getLessonAnalysisJsonSchema(),
    label: "lesson-analysis",
  });

  const parsedAnalysis = JSON.parse(rawAnalysisJson);
  const analysis = lessonAnalysisSchema.parse(parsedAnalysis);

  return { transcript, analysis };
}
