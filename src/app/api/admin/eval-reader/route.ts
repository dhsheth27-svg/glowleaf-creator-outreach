import { timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";
import { api, jsonError } from "@/server/http";
import { evaluate } from "@/server/llm/evaluate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Runs the labelled reply corpus through the live AI reader. Protected by CRON_SECRET (it spends API credits). */
export const GET = api(async (req: Request) => {
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!env.CRON_SECRET || !same(given, env.CRON_SECRET)) return jsonError(401, "UNAUTHORIZED", "Missing or wrong key.");
  if (!env.GEMINI_API_KEY) return jsonError(409, "AI_READER_OFF", "GEMINI_API_KEY is not configured.");
  const q = new URL(req.url).searchParams;
  const offset = Math.max(0, Number(q.get("offset") ?? 0) || 0);
  const limit = Math.min(250, Math.max(1, Number(q.get("limit") ?? 250) || 250));
  const concurrency = Math.min(8, Math.max(1, Number(q.get("concurrency") ?? 2) || 2));
  const r = await evaluate({ offset, limit, concurrency });
  return Response.json({ ok: true, model: env.GEMINI_MODEL, ...r });
});
