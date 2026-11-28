import { api, notFound } from "@/server/http";
import { findRun, runMessages } from "@/server/runs/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api(async (_req: Request, ctx: RouteContext<"/api/runs/[id]/messages">) => {
  const run = await findRun((await ctx.params).id);
  if (!run) return notFound();
  return Response.json({ ok: true, runId: run.id, ...(await runMessages(run.id)) });
});
