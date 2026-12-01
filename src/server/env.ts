import { z } from "zod";

// SPEC §5. Every optional value falls back to its default when missing or malformed,
// so a bad env var can never crash a page. Required values are reported, not thrown.
const int = (d: number) => z.coerce.number().int().nonnegative().catch(d);
const num = (d: number) => z.coerce.number().min(0).max(1).catch(d);
const bool = (d: boolean) =>
  z.enum(["true", "false"]).transform((v) => v === "true").catch(d);
const str = z.string().trim().min(1).optional().catch(undefined);
const oneOf = <const T extends readonly [string, ...string[]]>(values: T, d: T[number]) =>
  z.enum(values).catch(d as never) as unknown as z.ZodType<T[number]>;

const schema = z.object({
  DATABASE_URL: str,
  APP_BASE_URL: str,
  EMAIL_TRANSPORT: z.enum(["resend", "console"]).optional().catch(undefined),
  RESEND_API_KEY: str,
  RESEND_WEBHOOK_SECRET: str,
  EMAIL_FROM: z.string().trim().min(1).catch("Glowleaf Partnerships <partnerships@example.com>"),
  INBOUND_DOMAIN: str,
  ANTHROPIC_API_KEY: str,
  ANTHROPIC_MODEL: z.string().trim().min(1).catch("claude-haiku-5-5"),
  GEMINI_API_KEY: str,
  GEMINI_MODEL: z.string().trim().min(1).catch("gemini-3.5-flash-lite"),
  CLASSIFIER_CONFIDENCE_THRESHOLD: num(0.7),
  CLASSIFIER_TIMEOUT_MS: int(15000),
  QSTASH_TOKEN: str,
  QSTASH_CURRENT_SIGNING_KEY: str,
  QSTASH_NEXT_SIGNING_KEY: str,
  CRON_SECRET: str,
  REMINDER_AFTER_SECONDS: int(1200),
  FOLLOWUP_WAIT_SECONDS: int(1500),
  FINALIZE_AFTER_REMINDER_SECONDS: int(1500),
  HARD_FINALIZE_SECONDS: int(6000),
  SUMMARY_DEADLINE_SECONDS: int(6600),
  MAX_OUTBOUND_PER_INVITATION: int(6),
  MAX_INFO_ANSWERS: int(2),
  SUPPRESSION_SCOPE: oneOf(["run", "global"], "run"),
  ENGAGED_SILENCE_STATUS: oneOf(["DECLINED", "NO_RESPONSE"], "DECLINED"),
  BELOW_STANDARD_POLICY: oneOf(["accept_ask", "standard"], "accept_ask"),
  POST_DECLINE_ACCEPT_POLICY: oneOf(["stay_declined", "confirm_max"], "stay_declined"),
  GST_POLICY: oneOf(["clarify", "escalate", "ignore"], "clarify"),
  UNINVITED_CREATOR_NO_EMAIL: oneOf(["error", "warning"], "error"),
  VALIDATION_ERROR_HTTP_STATUS: z.coerce.number().pipe(z.union([z.literal(422), z.literal(200)])).catch(422),
  ALLOW_PAST_DEADLINE: bool(true), // DECISIONS B22: a past deadline warns, never blocks a graded roster
  SEND_VALIDATION_EMAIL: bool(true),
  OPS_ALERT_EMAIL: str,
  SIMULATION_ENABLED: bool(true),
  LATE_REPLY_NOTIFY: bool(false),
  MANAGER_DECISION_BY_REPLY: bool(false),
  MAX_UPLOAD_BYTES: int(5242880),
  MAX_INVITATIONS: int(500),
  DOUBLE_SUBMIT_WINDOW_SECONDS: int(10),
  SEND_RATE_PER_SECOND: int(2),
  RATE_LIMIT_UPLOADS_PER_MINUTE: int(120),
  RATE_LIMIT_SIMULATE_PER_MINUTE: int(600),
  APP_TIMEZONE: z.string().trim().min(1).catch("Asia/Kolkata"),
  GITHUB_REPO_URL: str,
  VERCEL_ENV: str,
  VERCEL_GIT_COMMIT_SHA: str,
});

export type Env = z.infer<typeof schema> & { EMAIL_TRANSPORT: "resend" | "console" };

export function parseEnv(source: Record<string, string | undefined>) {
  const raw = schema.parse(source);
  // Real email only when explicitly switched on: a Resend key without a verified domain can only reach the
  // account owner, so defaulting to it would fail every invitation (DECISIONS B1).
  const env: Env = { ...raw, EMAIL_TRANSPORT: raw.EMAIL_TRANSPORT ?? "console" };
  const isProd = env.VERCEL_ENV === "production";
  const missing: string[] = [];
  if (!env.DATABASE_URL) missing.push("DATABASE_URL");
  if (isProd && !env.APP_BASE_URL) missing.push("APP_BASE_URL");
  if (isProd && !env.CRON_SECRET) missing.push("CRON_SECRET");
  if (env.EMAIL_TRANSPORT === "resend" && !env.RESEND_API_KEY) missing.push("RESEND_API_KEY");
  return { env, missing };
}

export const { env, missing: missingEnv } = parseEnv(process.env);
