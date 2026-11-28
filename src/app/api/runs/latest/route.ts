import { api, notFound } from "@/server/http";
import { lazyTick } from "@/server/scheduler/tick";
import { latestRunId, runStatus } from "@/server/runs/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = api(async () => {
  const id = await latestRunId();
  if (!id) return notFound("No runs yet. Upload a roster first; run");
  await lazyTick(id);
  return Response.json(await runStatus(id));
});
