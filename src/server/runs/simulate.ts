import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { dispatchOutbox } from "../email/outbox";
import { sleep } from "../clock";
import { getDb } from "../db/client";
import { invitations, runCreators, runs } from "../db/schema";
import { tickRun } from "../scheduler/tick";
import { processInbound } from "./processInbound";
import { recordEvent } from "./persist";
import { realNow } from "../clock";

/** Make sure queued invites have gone out before moving the clock (an upload sends them in the background). */
async function settleSends(runId: string) {
  const db = await getDb();
  for (let i = 0; i < 20; i++) {
    await dispatchOutbox({ runId });
    const pending = await db.select({ id: invitations.id }).from(invitations).where(and(eq(invitations.runId, runId), eq(invitations.state, "PENDING_SEND"))).limit(1);
    if (!pending.length) return;
    await sleep(250);
  }
}

// SPEC §14.4, §15.3: inject replies through the real pipeline, and fast-forward one run's clock.

export async function findInvitation(inviteId: string, runId?: string | null) {
  const db = await getDb();
  const rows = await db.select({ inv: invitations, c: runCreators, run: runs }).from(invitations)
    .innerJoin(runCreators, eq(runCreators.id, invitations.creatorRef)).innerJoin(runs, eq(runs.id, invitations.runId))
    .where(and(sql`lower(${invitations.inviteId}) = ${inviteId.trim().toLowerCase()}`, runId ? eq(invitations.runId, runId) : undefined))
    .orderBy(desc(runs.startedAt)).limit(1);
  return rows[0] ?? null;
}

export async function simulateReply(input: { runId?: string | null; inviteId: string; text: string; subject?: string; from?: string; autoReply?: boolean; html?: string | null; headers?: Record<string, string> }) {
  const found = await findInvitation(input.inviteId, input.runId);
  if (!found) return null;
  const headers: Record<string, string> = { ...(input.headers ?? {}), ...(input.autoReply ? { "Auto-Submitted": "auto-replied" } : {}) };
  return processInbound({
    source: "simulator", invitationId: found.inv.id, from: input.from ?? found.c.email, to: [], cc: [],
    subject: input.subject ?? found.inv.threadSubject, text: input.text, html: input.html ?? null, headers, attachments: [],
  });
}

export async function simulateBounce(input: { runId?: string | null; inviteId: string }) {
  const found = await findInvitation(input.inviteId, input.runId);
  if (!found) return null;
  return processInbound({
    source: "simulator", invitationId: found.inv.id, from: "mailer-daemon@simulator.local", to: [], cc: [], forceBounce: true,
    subject: "Delivery Status Notification (Failure)", text: `Delivery to ${found.c.email} failed permanently.`, html: null, headers: {}, attachments: [],
  });
}

/** Move one run's clock forward and process whatever became due. */
export async function advanceClock(runId: string, seconds: number) {
  await settleSends(runId);
  const db = await getDb();
  const s = Math.max(0, Math.min(Math.round(seconds), 7 * 24 * 3600));
  const [run] = await db.update(runs).set({ clockOffsetSeconds: sql`${runs.clockOffsetSeconds} + ${s}` }).where(eq(runs.id, runId)).returning();
  if (!run) return null;
  await recordEvent(db, { runId, at: new Date(realNow() + run.clockOffsetSeconds * 1000), type: "CLOCK_ADVANCED", explanation: `Demo clock moved forward ${Math.round(s / 60)} min.` });
  const tick = await tickRun(runId);
  return { runId, clockOffsetSeconds: run.clockOffsetSeconds, ...tick };
}

/** Seconds until the next thing happens in this run (a reminder, a close, the cut-off). */
export async function secondsToNextEvent(runId: string): Promise<number | null> {
  await settleSends(runId);
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!run || run.status === "COMPLETE") return null;
  const [next] = await db.select({ at: invitations.nextCheckAt }).from(invitations)
    .where(and(eq(invitations.runId, runId), isNull(invitations.finalStatus), ne(invitations.state, "PENDING_SEND"))).orderBy(asc(invitations.nextCheckAt)).limit(1);
  if (!next?.at) return null;
  const now = realNow() + run.clockOffsetSeconds * 1000;
  return Math.max(1, Math.ceil((next.at.getTime() - now) / 1000));
}

export async function advanceToNext(runId: string) {
  const s = await secondsToNextEvent(runId);
  return s == null ? advanceClock(runId, 0) : advanceClock(runId, s);
}

/** Keep fast-forwarding until every invitation is final and the summary is out. */
export async function runToCompletion(runId: string) {
  let last = null;
  for (let i = 0; i < 40; i++) {
    last = await advanceToNext(runId);
    if (!last || last.complete) break;
  }
  return last;
}
