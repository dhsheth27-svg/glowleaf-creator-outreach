import { timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";
import { api, jsonError } from "@/server/http";
import { tickAll } from "@/server/scheduler/tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Scheduler tick (SPEC §14.1): hit every minute by cron-job.org, daily by Vercel Cron. */
const handler = api(async (req: Request) => {
  const secret = env.CRON_SECRET;
  if (!secret) {
    if (env.VERCEL_ENV === "production") return jsonError(503, "CRON_SECRET_MISSING", "CRON_SECRET is not configured.");
  } else {
    const given = new URL(req.url).searchParams.get("key") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? req.headers.get("x-cron-secret") ?? "";
    if (!same(given, secret)) return jsonError(401, "UNAUTHORIZED", "Missing or wrong cron key.");
  }
  const started = Date.now();
  const r = await tickAll();
  return Response.json({ ok: true, ...r, ms: Date.now() - started });
});

export const GET = handler;
export const POST = handler;
