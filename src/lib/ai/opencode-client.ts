import "server-only";
import { env } from "@/lib/env";
import { extractJsonText } from "./extract-json-text";

export interface OpenCodeJsonRequest {
  prompt: string;
  jsonSchema: Record<string, unknown>;
}

/** Fallback stays dormant until a key is present, so local/dev setups are unaffected. */
export function isOpenCodeConfigured(): boolean {
  return Boolean(env.OPENCODE_API_KEY);
}

/**
 * Call OpenCode Zen (OpenAI-compatible chat/completions) and return raw JSON text.
 *
 * The schema is embedded in the prompt rather than sent as `response_format`,
 * because structured-output support varies per model behind this gateway while
 * every model honours a plain "return only JSON" instruction.
 */
export async function generateJsonWithOpenCode({
  prompt,
  jsonSchema,
}: OpenCodeJsonRequest): Promise<string> {
  const apiKey = env.OPENCODE_API_KEY;
  if (!apiKey) throw new Error("OPENCODE_API_KEY is not configured");

  const response = await fetch(`${env.OPENCODE_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.OPENCODE_MODEL,
      messages: [
        {
          role: "system",
          content:
            "You return only raw JSON matching the requested schema. " +
            "No markdown fences, no commentary, no trailing text.",
        },
        {
          role: "user",
          content: `${prompt}\n\nReturn JSON matching this schema exactly:\n${JSON.stringify(
            jsonSchema
          )}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(env.OPENCODE_TIMEOUT_MS),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `OpenCode request failed (${response.status}): ${body.slice(0, 300)}`
    );
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("OpenCode returned empty content");
  }

  return extractJsonText(content);
}
