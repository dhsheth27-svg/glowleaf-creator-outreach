import { api } from "@/server/http";
import { unmatchedInbox } from "@/server/runs/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Inbound email that couldn't be matched to any invitation (SPEC §10.3 step 5). */
export const GET = api(async () => Response.json({ ok: true, emails: await unmatchedInbox() }));
