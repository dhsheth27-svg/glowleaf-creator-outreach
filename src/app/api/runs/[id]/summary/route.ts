import { api, notFound } from "@/server/http";
import { lazyTick } from "@/server/scheduler/tick";
import { findRun, runStatus, summaryText } from "@/server/runs/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** SPEC §13.4: the exact summary text (text/plain), or JSON with ?format=json. */
export const GET = api(async (req: Request, ctx: RouteContext<"/api/runs/[id]/summary">) => {
  const run = await findRun((await ctx.params).id);
  if (!run) return notFound();
  await lazyTick(run.id);
  const q = new URL(req.url).searchParams;
  const preview = ["1", "true"].includes(q.get("preview") ?? "");
  const s = await summaryText(run.id, { manager: q.get("manager"), preview });
  if (!s.complete) {
    return Response.json({ ok: false, error: { code: "RUN_NOT_COMPLETE", message: "Some invitations are still in progress. Add ?preview=true to see the summary so far." }, status: await runStatus(run.id) }, { status: 409 });
  }
  if (q.get("format") === "json") return Response.json({ ok: true, runId: run.id, complete: !preview || run.status === "COMPLETE", subject: "Creator outreach summary", text: s.text, managers: s.groups, lines: s.lines });
  return new Response(s.text, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
});
