import { api, notFound } from "@/server/http";
import { lazyTick } from "@/server/scheduler/tick";
import { findRun, runStatus } from "@/server/runs/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = api(async (_req: Request, ctx: RouteContext<"/api/runs/[id]">) => {
  const run = await findRun((await ctx.params).id);
  if (!run) return notFound();
  await lazyTick(run.id);
  return Response.json(await runStatus(run.id));
});
