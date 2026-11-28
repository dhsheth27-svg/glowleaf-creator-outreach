import { api, notFound } from "@/server/http";
import { findRun, runStatus } from "@/server/runs/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Spreadsheet apps run cells starting with = + - @ as formulas; prefix them so exported data stays data.
const cell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Results as CSV (SPEC §16.6 optional extra). */
export const GET = api(async (_req: Request, ctx: RouteContext<"/api/runs/[id]/export">) => {
  const run = await findRun((await ctx.params).id);
  if (!run) return notFound();
  const s = (await runStatus(run.id))!;
  const head = ["invite_id", "creator_id", "creator_name", "creator_email", "campaign", "deliverables", "post_deadline", "manager_email", "standard_fee", "max_fee", "status", "final_fee", "reason", "counter_used", "clarification_used", "reminder_sent", "emails_sent"];
  const rows = s.invitations.map((i) => [i.inviteId, i.creatorId, i.creatorName, i.creatorEmail, i.campaign, i.deliverables, i.postDeadline, i.managerEmail, i.standardFee, i.maxFee, i.status, i.finalFee ?? "", i.reason, i.flags.counterUsed, i.flags.clarificationUsed, i.flags.reminderSent, i.outboundCount]);
  const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="glowleaf_results_${run.token}.csv"` } });
});
