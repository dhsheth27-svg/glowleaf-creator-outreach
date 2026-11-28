import { z } from "zod";
import { api, notFound, readJson } from "@/server/http";
import { simulateReply } from "@/server/runs/simulate";
import { notFoundInvite, resolveRunId, runRef, simGate } from "@/server/simHttp";

export const runtime = "nodejs";
export const maxDuration = 60;

const Body = z.object({
  runId: runRef.optional().nullable(),
  inviteId: z.string().trim().min(1).max(64),
  text: z.string().max(20000).default(""),
  subject: z.string().max(500).optional(),
  from: z.string().max(320).optional(),
  autoReply: z.boolean().optional(),
  html: z.string().max(100000).optional().nullable(),
});

/** Inject a creator reply through the exact same pipeline as real email. */
export const POST = api(async (req: Request) => {
  const off = await simGate(req);
  if (off) return off;
  const b = await readJson(req, Body);
  const runId = await resolveRunId(b.runId);
  if (runId === undefined) return notFound();
  const r = await simulateReply({ ...b, runId });
  if (!r) return notFoundInvite(b.inviteId);
  if (r.duplicate || !r.routed) return Response.json(r);
  const { inboundId, routed, duplicate, ...rest } = r;
  void inboundId; void routed; void duplicate;
  return Response.json(rest);
});
