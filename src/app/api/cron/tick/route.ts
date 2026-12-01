import { timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";
import { api, jsonError } from "@/server/http";
import { heartbeat, tickAll } from "@/server/scheduler/tick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Scheduler tick (SPEC §14.1): with the key, a full tick; without it, the throttled public heartbeat (DECISIONS B20). */
const handler = api(async (req: Request) => {
  const secret = env.CRON_SECRET;
  const given = new URL(req.url).searchParams.get("key") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? req.headers.get("x-cron-secret") ?? "";
  if (secret && given && !same(given, secret)) return jsonError(401, "UNAUTHORIZED", "Wrong cron key.");
  // No key: a public, throttled heartbeat (any free pinger can call this URL every minute without a secret).
  if (secret && !given) {
    const r = await heartbeat();
    return Response.json({ ok: true, heartbeat: true, throttled: r === null, ...(r ?? {}) });
  }
  if (!secret && env.VERCEL_ENV === "production") return jsonError(503, "CRON_SECRET_MISSING", "CRON_SECRET is not configured.");
  const started = Date.now();
  const r = await tickAll();
  return Response.json({ ok: true, ...r, ms: Date.now() - started });
});

export const GET = handler;
export const POST = handler;
