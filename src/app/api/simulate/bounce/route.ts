import { z } from "zod";
import { api, notFound, readJson } from "@/server/http";
import { simulateBounce } from "@/server/runs/simulate";
import { notFoundInvite, resolveRunId, runRef, simGate } from "@/server/simHttp";

export const runtime = "nodejs";
export const maxDuration = 60;

const Body = z.object({ runId: runRef.optional().nullable(), inviteId: z.string().trim().min(1).max(64) });

export const POST = api(async (req: Request) => {
  const off = await simGate(req);
  if (off) return off;
  const b = await readJson(req, Body);
  const runId = await resolveRunId(b.runId);
  if (runId === undefined) return notFound();
  const r = await simulateBounce({ ...b, runId });
  if (!r) return notFoundInvite(b.inviteId);
  return Response.json(r);
});
