import { env } from "@/server/env";
import { buildInfo } from "@/server/build";
import { safe } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = safe(async () => {
  const b = buildInfo();
  // shortcut: database is "configured", not "reachable"; Phase 3 replaces this with a real ping.
  const checks = {
    database: Boolean(env.DATABASE_URL),
    resendConfigured: Boolean(env.RESEND_API_KEY && env.RESEND_WEBHOOK_SECRET),
    inboundDomainConfigured: Boolean(env.INBOUND_DOMAIN),
    anthropicConfigured: Boolean(env.ANTHROPIC_API_KEY),
    qstashConfigured: Boolean(env.QSTASH_TOKEN && env.QSTASH_CURRENT_SIGNING_KEY && env.QSTASH_NEXT_SIGNING_KEY),
    cronSecretConfigured: Boolean(env.CRON_SECRET),
  };
  return Response.json({
    ok: checks.database,
    time: new Date().toISOString(),
    commit: b.commit,
    commitUrl: b.commitUrl,
    repo: b.repo,
    emailTransport: b.emailTransport,
    missingEnv: b.missingEnv,
    checks,
  });
});
