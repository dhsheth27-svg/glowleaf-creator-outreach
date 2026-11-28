import { z } from "zod";
import { api, notFound, readJson } from "@/server/http";
import { advanceClock, advanceToNext, runToCompletion } from "@/server/runs/simulate";
import { runStatus } from "@/server/runs/status";
import { resolveRunId, runRef, simGate } from "@/server/simHttp";

export const runtime = "nodejs";
export const maxDuration = 60;

const Body = z.object({
  runId: runRef,
  seconds: z.number().min(0).max(7 * 24 * 3600).optional(),
  minutes: z.number().min(0).max(7 * 24 * 60).optional(),
  mode: z.enum(["seconds", "next", "complete"]).optional(),
});

/** Virtual clock (SPEC §14.4): +N seconds, to the next event, or all the way to completion. */
export const POST = api(async (req: Request) => {
  const off = await simGate(req);
  if (off) return off;
  const b = await readJson(req, Body);
  const runId = await resolveRunId(b.runId);
  if (!runId) return notFound();
  const mode = b.mode ?? (b.seconds == null && b.minutes == null ? "next" : "seconds");
  const r = mode === "complete" ? await runToCompletion(runId) : mode === "next" ? await advanceToNext(runId) : await advanceClock(runId, b.seconds ?? (b.minutes ?? 0) * 60);
  return Response.json({ ok: true, mode, result: r, status: await runStatus(runId) });
});
