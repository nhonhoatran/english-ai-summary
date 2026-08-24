import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().optional(),
  GEMINI_API_KEY: z.string().min(1),
  APP_PASSWORD: z.string().min(8),
  AUTH_SECRET: z.string().min(32),
  CRON_SECRET: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.6-flash"),
  // OpenCode Zen is an optional fallback provider: absent key simply disables it.
  OPENCODE_API_KEY: z.string().optional(),
  OPENCODE_BASE_URL: z.string().default("https://opencode.ai/zen/v1"),
  OPENCODE_MODEL: z.string().default("claude-haiku-4-5"),
  OPENCODE_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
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
      GEMINI_MODEL: process.env.GEMINI_MODEL ?? "gemini-3.6-flash",
      OPENCODE_BASE_URL: process.env.OPENCODE_BASE_URL ?? "https://opencode.ai/zen/v1",
      OPENCODE_MODEL: process.env.OPENCODE_MODEL ?? "claude-haiku-4-5",
      OPENCODE_TIMEOUT_MS: Number(process.env.OPENCODE_TIMEOUT_MS ?? 60000),
    } as unknown as z.infer<typeof schema>);
