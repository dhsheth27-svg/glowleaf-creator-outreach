import { and, eq, inArray, sql } from "drizzle-orm";
import { renderSummary } from "@/core/email/templates";
import { allFinal, buildSummaries, type FinalStatus } from "@/core/summary/build";
import { realNow } from "../clock";
import { settings } from "../config";
import { getDb } from "../db/client";
import { invitations, messages, runs, summaries } from "../db/schema";
import { dispatchOutbox, queue } from "../email/outbox";
import { log } from "../log";
import { recordEvent } from "./persist";

// SPEC §13.3: once every invitation is final, each manager gets exactly one summary.
// The unique (run, manager) claim row is the guard against two webhooks finishing at the same moment.

export async function checkRunCompletion(runId: string): Promise<boolean> {
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!run) return false;
  if (run.status === "COMPLETE") return true;
  const invs = await db.select().from(invitations).where(eq(invitations.runId, runId));
  if (!allFinal(invs.map((i) => ({ finalStatus: i.finalStatus as FinalStatus | null })))) return false;

  const now = new Date(realNow() + run.clockOffsetSeconds * 1000);
  const groups = buildSummaries(invs.map((i) => ({ inviteId: i.inviteId, sortOrder: i.sortOrder, managerEmail: i.managerEmail, finalStatus: i.finalStatus as FinalStatus, finalFee: i.finalFee })));
  for (const g of groups) {
    const expected = invs.filter((i) => i.managerEmail.trim().toLowerCase() === g.managerEmail.toLowerCase()).length;
    if (g.lines.length !== expected) {
      log.error("summary line count mismatch; not sending", { runId, manager: g.managerEmail });
      await recordEvent(db, { runId, at: now, type: "ALERT", explanation: `Summary for ${g.managerEmail} had ${g.lines.length} lines for ${expected} invitations; held back.` });
      continue;
    }
    await db.transaction(async (tx) => {
      const [claim] = await tx.insert(summaries).values({ runId, managerEmail: g.managerEmail, claimedAt: now, body: g.body }).onConflictDoNothing().returning();
      if (!claim) return; // someone else is sending this one
      const email = renderSummary(g.body);
      const key = `${runId}:SUMMARY:${g.managerEmail.toLowerCase()}`;
      await queue(tx, { runId, invitationId: null, kind: "SUMMARY", to: g.managerEmail, from: settings.emailFrom, replyTo: null, subject: email.subject, textBody: email.text, htmlBody: "", feeInBody: null, idempotencyKey: key });
      const [m] = await tx.select({ id: messages.id }).from(messages).where(eq(messages.idempotencyKey, key));
      await tx.update(summaries).set({ messageId: m.id }).where(eq(summaries.id, claim.id));
      await recordEvent(tx, { runId, at: now, type: "SUMMARY_QUEUED", explanation: `Every invitation is final. Summary queued for ${g.managerEmail} (${g.lines.length} line${g.lines.length === 1 ? "" : "s"}).` });
    });
  }

  await dispatchOutbox({ runId });
  return markCompleteIfSent(runId);
}

async function markCompleteIfSent(runId: string): Promise<boolean> {
  const db = await getDb();
  const rows = await db.select({ s: summaries, m: messages }).from(summaries).innerJoin(messages, eq(messages.id, summaries.messageId)).where(eq(summaries.runId, runId));
  for (const r of rows) {
    if ((r.m.status === "SENT" || r.m.status === "SIMULATED") && !r.s.sentAt) await db.update(summaries).set({ sentAt: r.m.sentAt }).where(eq(summaries.id, r.s.id));
  }
  const managers = await db.select({ n: sql<number>`count(distinct lower(${invitations.managerEmail}))::int` }).from(invitations).where(eq(invitations.runId, runId));
  const done = rows.filter((r) => r.m.status === "SENT" || r.m.status === "SIMULATED").length;
  if (rows.length && done === Number(managers[0].n)) {
    const [run] = await db.update(runs).set({ status: "COMPLETE", completedAt: new Date(realNow()) }).where(and(eq(runs.id, runId), eq(runs.status, "RUNNING"))).returning();
    if (run) await recordEvent(db, { runId, at: new Date(realNow() + run.clockOffsetSeconds * 1000), type: "RUN_COMPLETE", explanation: "Every summary has been sent. Run complete." });
    return true;
  }
  return false;
}

/** Summaries that failed permanently are re-queued once more by the tick. */
export async function retryFailedSummaries(runId: string) {
  const db = await getDb();
  await db.update(messages).set({ status: "QUEUED", attempts: 0 }).where(and(eq(messages.runId, runId), eq(messages.kind, "SUMMARY"), inArray(messages.status, ["FAILED"])));
}
