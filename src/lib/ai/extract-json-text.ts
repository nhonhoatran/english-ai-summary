/**
 * OpenAI-compatible providers return free-form text, so a model may wrap its
 * JSON in a ```json fence or add a short preamble. Gemini's structured output
 * never does this, which is why the fallback path needs the extra step.
 */
export function extractJsonText(content: string): string {
  const trimmed = content.trim();

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]?.trim()) return fenced[1].trim();

  // Fall back to the outermost object/array so a stray preamble is dropped.
  const start = firstIndexOf(trimmed, ["{", "["]);
  const end = lastIndexOf(trimmed, ["}", "]"]);
  if (start !== -1 && end !== -1 && end > start) {
    return trimmed.slice(start, end + 1);
  }

  return trimmed;
}

function firstIndexOf(text: string, chars: string[]): number {
  const found = chars.map((c) => text.indexOf(c)).filter((i) => i !== -1);
  return found.length ? Math.min(...found) : -1;
}

function lastIndexOf(text: string, chars: string[]): number {
  return Math.max(...chars.map((c) => text.lastIndexOf(c)));
}
