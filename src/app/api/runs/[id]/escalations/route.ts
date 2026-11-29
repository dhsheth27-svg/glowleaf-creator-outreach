import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { invitations } from "@/server/db/schema";
import { env } from "@/server/env";
import { api, jsonError, notFound, readJson } from "@/server/http";
import { rateLimit } from "@/server/rateLimit";
import { decideEscalation } from "@/server/runs/escalations";
import { findRun } from "@/server/runs/status";

export const runtime = "nodejs";
export const maxDuration = 60;

const Body = z.object({ inviteId: z.string().trim().min(1).max(64), decision: z.enum(["approve", "decline"]), note: z.string().max(500).optional().nullable() });

/** The manager approves or declines an escalated request. The summary never changes. */
export const POST = api(async (req: Request, ctx: RouteContext<"/api/runs/[id]/escalations">) => {
  const limited = await rateLimit(req, "decide", env.RATE_LIMIT_SIMULATE_PER_MINUTE);
  if (limited) return limited;
  const run = await findRun((await ctx.params).id);
  if (!run) return notFound();
  const b = await readJson(req, Body);
  const db = await getDb();
  const [inv] = await db.select({ id: invitations.id }).from(invitations)
    .where(and(eq(invitations.runId, run.id), sql`lower(${invitations.inviteId}) = ${b.inviteId.toLowerCase()}`)).limit(1);
  if (!inv) return jsonError(404, "INVITATION_NOT_FOUND", `No invitation ${b.inviteId} in this run.`);
  const r = await decideEscalation(inv.id, b.decision, b.note);
  return r.ok ? Response.json(r) : jsonError(r.status, r.code, r.message);
});
