import { api, notFound } from "@/server/http";
import { findRun, runEvents } from "@/server/runs/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api(async (_req: Request, ctx: RouteContext<"/api/runs/[id]/events">) => {
  const run = await findRun((await ctx.params).id);
  if (!run) return notFound();
  return Response.json({ ok: true, runId: run.id, events: await runEvents(run.id) });
});
