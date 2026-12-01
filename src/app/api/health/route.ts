import { gmailStatus } from "@/server/email/gmail";
import { heartbeatSoon } from "@/server/scheduler/tick";
import { sql } from "drizzle-orm";
import { env } from "@/server/env";
import { buildInfo } from "@/server/build";
import { dbKind, getDb } from "@/server/db/client";
import { safe } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** SPEC §15.4: booleans only, never secret values. 200 even when optional checks fail. */
export const GET = safe(async () => {
  heartbeatSoon();
  const b = buildInfo();
  let database = false;
  let storage: string | null = null;
  let dbError: string | null = null;
  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
    database = true;
    storage = (await dbKind()) === "neon" ? "neon" : "memory (not persistent)";
  } catch (err) {
    dbError = String(err).slice(0, 120);
  }
  const checks = {
    database,
    databasePersistent: storage === "neon",
    resendConfigured: Boolean(env.RESEND_API_KEY && env.RESEND_WEBHOOK_SECRET),
    inboundDomainConfigured: Boolean(env.INBOUND_DOMAIN),
    aiReaderConfigured: Boolean(env.GEMINI_API_KEY),
    qstashConfigured: Boolean(env.QSTASH_TOKEN && env.QSTASH_CURRENT_SIGNING_KEY && env.QSTASH_NEXT_SIGNING_KEY),
    cronSecretConfigured: Boolean(env.CRON_SECRET),
  };
  return Response.json({
    ok: database,
    time: new Date().toISOString(),
    commit: b.commit,
    commitUrl: b.commitUrl,
    repo: b.repo,
    emailTransport: b.emailTransport,
    gmail: await gmailStatus().then((g) => ({ configured: g.configured, connected: g.connected, account: g.email, lastPollAt: g.lastPollAt, problem: g.lastError })),
    storage,
    simulationEnabled: env.SIMULATION_ENABLED,
    aiReader: env.GEMINI_API_KEY ? `gemini (${env.GEMINI_MODEL})` : "rules only",
    missingEnv: b.missingEnv,
    checks,
    ...(dbError ? { databaseError: "Database not reachable" } : {}),
  });
});
