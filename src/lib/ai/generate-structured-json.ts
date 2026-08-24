import "server-only";
import type { Schema } from "@google/genai";
import { ai, GEMINI_MODEL } from "@/lib/gemini/client";
import { generateJsonWithOpenCode, isOpenCodeConfigured } from "./opencode-client";

export interface StructuredJsonRequest {
  prompt: string;
  /** OpenAPI-shaped schema; Gemini takes it directly, OpenCode gets it in-prompt. */
  jsonSchema: Record<string, unknown>;
  /** Short identifier used in logs and error messages, e.g. "lesson-analysis". */
  label: string;
}

/**
 * Single entry point for JSON-producing model calls.
 *
 * Gemini stays the primary provider. When it throws or returns nothing, and an
 * OpenCode key is configured, the same prompt is retried through OpenCode Zen.
 * Callers still validate the returned text with their own zod schema.
 */
export async function generateStructuredJson({
  prompt,
  jsonSchema,
  label,
}: StructuredJsonRequest): Promise<string> {
  let geminiError: string;

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        // The helpers emit plain OpenAPI-shaped objects; Gemini's Schema type is
        // structurally the same but nominally distinct, so a cast is required.
        responseSchema: jsonSchema as unknown as Schema,
      },
    });

    if (response.text?.trim()) return response.text;
    geminiError = "Gemini returned empty output";
  } catch (error: unknown) {
    geminiError = error instanceof Error ? error.message : String(error);
  }

  if (!isOpenCodeConfigured()) {
    throw new Error(`Gemini failed for ${label}: ${geminiError}`);
  }

  console.warn(`[ai] Gemini failed for ${label}, falling back to OpenCode: ${geminiError}`);

  try {
    return await generateJsonWithOpenCode({ prompt, jsonSchema });
  } catch (error: unknown) {
    const fallbackError = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Both providers failed for ${label}. Gemini: ${geminiError}. OpenCode: ${fallbackError}`
    );
  }
}
