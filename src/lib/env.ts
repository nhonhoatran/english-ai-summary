import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().optional(),
  AI_PROVIDER: z.enum(["gemini", "codex-cli"]).default("gemini"),
  GEMINI_API_KEY: z.string().optional().transform((value) => value?.trim() || undefined),
  APP_PASSWORD: z.string().min(8),
  AUTH_SECRET: z.string().min(32),
  CRON_SECRET: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.6-flash"),
  CODEX_CLI_PATH: z.string().default("codex"),
  CODEX_MODEL: z.string().optional(),
  CODEX_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
  // OpenCode Zen is an optional fallback provider: absent key simply disables it.
  OPENCODE_API_KEY: z.string().optional(),
  OPENCODE_BASE_URL: z.string().default("https://opencode.ai/zen/v1"),
  OPENCODE_MODEL: z.string().default("claude-haiku-4-5"),
  OPENCODE_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
}).superRefine((values, context) => {
  if (values.AI_PROVIDER === "gemini" && !values.GEMINI_API_KEY) {
    context.addIssue({
      code: "custom",
      path: ["GEMINI_API_KEY"],
      message: "GEMINI_API_KEY is required when AI_PROVIDER is gemini",
    });
  }
});

// Docker/CI build has no real secrets: Next.js still loads every route module
// during "collect page data", so validation must be skippable at build time.
// Runtime keeps validating strictly.
const skipValidation =
  process.env.SKIP_ENV_VALIDATION === "1" || process.env.SKIP_ENV_VALIDATION === "true";

const parsed = schema.safeParse(process.env);
if (!parsed.success && !skipValidation) {
  throw new Error(
    `Invalid environment: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ")}`
  );
}

export const env = parsed.success
  ? parsed.data
  : ({
      ...process.env,
      AI_PROVIDER: process.env.AI_PROVIDER ?? "gemini",
      GEMINI_MODEL: process.env.GEMINI_MODEL ?? "gemini-3.6-flash",
      CODEX_CLI_PATH: process.env.CODEX_CLI_PATH ?? "codex",
      CODEX_TIMEOUT_MS: Number(process.env.CODEX_TIMEOUT_MS ?? 120000),
      OPENCODE_BASE_URL: process.env.OPENCODE_BASE_URL ?? "https://opencode.ai/zen/v1",
      OPENCODE_MODEL: process.env.OPENCODE_MODEL ?? "claude-haiku-4-5",
      OPENCODE_TIMEOUT_MS: Number(process.env.OPENCODE_TIMEOUT_MS ?? 60000),
    } as unknown as z.infer<typeof schema>);
