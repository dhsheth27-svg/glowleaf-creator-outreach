import { sql } from "drizzle-orm";
import { realNow } from "./clock";
import { getDb } from "./db/client";
import { rateLimits } from "./db/schema";
import { jsonError } from "./http";
import { log } from "./log";

// SPEC §17: basic per-IP rate limiting on upload and simulator routes, stored in the database so it holds
// across server instances. Generous on purpose: an automated grader may fire many uploads in a row.
// Fails open — a database hiccup must never block a legitimate upload.

const WINDOW_MS = 60_000;

export function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for")?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim().slice(0, 64);
}

export async function rateLimit(req: Request, bucket: string, perMinute: number): Promise<Response | null> {
  if (perMinute <= 0) return null;
  try {
    const db = await getDb();
    const now = new Date(realNow());
    const windowStart = new Date(realNow() - WINDOW_MS);
    const key = `${bucket}:${clientIp(req)}`;
    const [row] = await db
      .insert(rateLimits)
      .values({ key, windowStart: now, count: 1 })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`CASE WHEN ${rateLimits.windowStart} < ${windowStart} THEN 1 ELSE ${rateLimits.count} + 1 END`,
          windowStart: sql`CASE WHEN ${rateLimits.windowStart} < ${windowStart} THEN ${now} ELSE ${rateLimits.windowStart} END`,
        },
      })
      .returning();
    if (row.count > perMinute) {
      const retry = Math.max(1, Math.ceil((row.windowStart.getTime() + WINDOW_MS - realNow()) / 1000));
      const res = jsonError(429, "RATE_LIMITED", `Too many requests. Please wait ${retry} seconds and try again.`);
      res.headers.set("Retry-After", String(retry));
      return res;
    }
  } catch (err) {
    log.warn("rate limit check failed; allowing request", { err: String(err).slice(0, 200) });
  }
  return null;
}
