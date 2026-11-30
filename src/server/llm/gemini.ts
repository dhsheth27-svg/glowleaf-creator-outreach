import type { Reading } from "@/core/reply/types";
import { sleep } from "../clock";
import { env } from "../env";
import { log } from "../log";
import type { ClassifierContext } from "./classifier";
import { LlmOutput, RESPONSE_SCHEMA, SYSTEM_PROMPT, toReading, userPrompt } from "./prompt";

// Gemini generateContent (REST): POST /v1beta/models/{model}:generateContent with the x-goog-api-key header, JSON mode via
// generationConfig.responseMimeType + responseJsonSchema; the text is at candidates[0].content.parts[0].text.
// Checked against ai.google.dev / aistudio.google.com docs on 29 Nov 2026. If the schema field is ever rejected
// (HTTP 400), we retry once in plain JSON mode — the schema is also described in the prompt, and zod validates
// the result either way. Any failure returns null, and the rules reader decides alone.

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
let schemaRejected = false;

// Total time we give Gemini per reply, retries included. Past it the rules reader decides alone, so a rate-limited
// key can never push a request past the hosting time limit (60 s).
const BUDGET_MS = 25_000;
// After a 429 we gave up on, skip Gemini until Google's retryDelay has passed (per instance), so a used-up
// quota costs each reply nothing instead of a 20 s wait.
let coolUntil = 0;
export const resetGeminiCooldownForTests = () => void (coolUntil = 0);

async function call(model: string, body: unknown, timeoutMs: number): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY ?? "" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

function request(stripped: string, ctx: ClassifierContext, withSchema: boolean) {
  return {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT + (withSchema ? "" : `\n\nReturn only JSON matching this JSON Schema:\n${JSON.stringify(RESPONSE_SCHEMA)}`) }] },
    contents: [{ role: "user", parts: [{ text: userPrompt(stripped, ctx) }] }],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 1024,
      responseMimeType: "application/json",
      ...(withSchema ? { responseJsonSchema: RESPONSE_SCHEMA } : {}),
    },
  };
}

function extractText(json: unknown): string | null {
  const parts = (json as { candidates?: { content?: { parts?: { text?: string }[] } }[] })?.candidates?.[0]?.content?.parts;
  return parts?.map((p) => p.text ?? "").join("").trim() || null;
}

/** How long Google's 429 says to wait (RetryInfo retryDelay: "12s", "15027.8s" or "4h10m27s"), in ms; capped at 1 hour. */
export function retryDelayMs(json: unknown, attempt: number): number {
  const details = (json as { error?: { details?: { retryDelay?: string }[] } })?.error?.details ?? [];
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?$/.exec(details.find((d) => d.retryDelay)?.retryDelay?.trim() ?? "");
  const s = m && (m[1] || m[2] || m[3]) ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : NaN;
  return Math.min(3_600_000, Number.isFinite(s) && s > 0 ? s * 1000 + 250 : 800 * 2 ** attempt);
}

export async function geminiRead(stripped: string, ctx: ClassifierContext): Promise<Reading | null> {
  if (!env.GEMINI_API_KEY || Date.now() < coolUntil) return null;
  const attempts = 4;
  const deadline = Date.now() + BUDGET_MS;
  const left = () => Math.min(env.CLASSIFIER_TIMEOUT_MS, deadline - Date.now());
  /** Waits before the next try, or says to stop when the wait plus a fair call (3 s) would not fit the budget. */
  const waitOrStop = async (ms: number) => {
    if (Date.now() + ms + 3000 > deadline) return false;
    await sleep(ms);
    return true;
  };
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      let r = await call(env.GEMINI_MODEL, request(stripped, ctx, !schemaRejected), left());
      // Only a complaint about the schema field itself switches to plain JSON mode (not e.g. a bad key).
      if (r.status === 400 && !schemaRejected && /schema|unknown name|invalid json payload/i.test(JSON.stringify(r.json))) {
        schemaRejected = true;
        log.warn("gemini rejected the response schema; using plain JSON mode", { detail: JSON.stringify(r.json).slice(0, 300) });
        r = await call(env.GEMINI_MODEL, request(stripped, ctx, false), left());
      }
      if (r.status === 429 || r.status >= 500) {
        const wait = r.status === 429 ? retryDelayMs(r.json, attempt) : 400 * 2 ** attempt;
        if (attempt === attempts - 1 || !(await waitOrStop(wait))) {
          if (r.status === 429) coolUntil = Date.now() + wait;
          log.warn("gemini unavailable; using rules only", { status: r.status, detail: JSON.stringify(r.json).slice(0, 600) });
          return null;
        }
        continue;
      }
      if (r.status !== 200) {
        log.warn("gemini error", { status: r.status, detail: JSON.stringify(r.json).slice(0, 300) });
        return null;
      }
      const text = extractText(r.json);
      if (!text) return null;
      const parsed = LlmOutput.safeParse(JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")));
      if (!parsed.success) {
        log.warn("gemini output failed validation", { issues: parsed.error.issues.slice(0, 3).map((i) => i.message) });
        return null;
      }
      return toReading(parsed.data);
    } catch (err) {
      log.warn("gemini call failed", { attempt, err: String(err).slice(0, 200) });
      if (attempt === attempts - 1 || !(await waitOrStop(400 * 2 ** attempt))) return null;
    }
  }
  return null;
}
