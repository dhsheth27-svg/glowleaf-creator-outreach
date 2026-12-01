import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { subjectIsValid } from "@/core/email/subjects";
import { markInviteSent } from "@/core/engine/timers";
import { sleep, realNow } from "../clock";
import { settings } from "../config";
import { getDb, type Q } from "../db/client";
import { invitations, messages, runs, suppressions, type Message } from "../db/schema";
import { log } from "../log";
import { toEngine, toRowPatch } from "../runs/model";
import { recordEvent, settleTimers } from "../runs/persist";
import { consoleTransport, getTransport, isTestAddress, SendError } from "./transport";

// SPEC §11.5: the transactional outbox. Rows are written in the same transaction as the decision;
// dispatch happens after commit, with last-line-of-defence guards. Retries never double-send.

export type NewMessage = typeof messages.$inferInsert;

const MANAGER_KINDS = new Set(["ESCALATION_MANAGER", "SUMMARY", "VALIDATION_ERROR"]);
const FINAL_NOTICES = new Set(["CONFIRM", "DECLINE_OVER_MAX", "DECLINE_THANKS", "UNCLEAR_CLOSE", "ESCALATION_HOLD"]);
const MAX_ATTEMPTS = 3;

export const newMessageId = () => `<${randomUUID()}@${settings.inboundDomain ?? "glowleaf-outreach.local"}>`;
export const replyAddress = (replyToken: string) => (settings.inboundDomain ? `reply+${replyToken}@${settings.inboundDomain}` : null);

export async function queue(q: Q, msg: NewMessage) {
  await q.insert(messages).values({ rfcMessageId: newMessageId(), createdAt: new Date(realNow()), ...msg }).onConflictDoNothing({ target: messages.idempotencyKey });
}

/** Mark not-yet-sent creator emails as SUPPRESSED (opt-out, bounce, cut-off). */
export async function cancelQueued(q: Q, where: { invitationId?: string; to?: string; runId?: string | null }) {
  const conds = [inArray(messages.status, ["QUEUED"]), sql`${messages.kind} NOT IN ('ESCALATION_MANAGER','SUMMARY','VALIDATION_ERROR')`];
  if (where.invitationId) conds.push(eq(messages.invitationId, where.invitationId));
  if (where.to) conds.push(sql`lower(${messages.to}) = ${where.to.toLowerCase()}`);
  if (where.runId) conds.push(eq(messages.runId, where.runId));
  await q.update(messages).set({ status: "SUPPRESSED", lastError: "Cancelled before sending" }).where(and(...conds));
}

async function isSuppressed(q: Q, email: string, runId: string | null) {
  const rows = await q
    .select({ id: suppressions.id })
    .from(suppressions)
    .where(and(eq(suppressions.emailNorm, email.toLowerCase()), runId ? or(isNull(suppressions.runId), eq(suppressions.runId, runId)) : isNull(suppressions.runId)))
    .limit(1);
  return rows.length > 0;
}

/** Why a message must not go out, or null when it may. */
async function guard(q: Q, m: Message): Promise<{ status: "BLOCKED" | "SUPPRESSED" | "WAIT"; reason: string } | null> {
  const inv = m.invitationId ? (await q.select().from(invitations).where(eq(invitations.id, m.invitationId)).limit(1))[0] : undefined;
  if (!subjectIsValid(m.kind, m.subject, inv?.inviteId ?? null)) return { status: "BLOCKED", reason: "Subject doesn't match the required format" };
  if (m.kind === "SUMMARY" && m.runId) {
    // Escalation emails always go before the summary (SPEC §23.5).
    const pending = await q.select({ id: messages.id }).from(messages)
      .where(and(eq(messages.runId, m.runId), eq(messages.kind, "ESCALATION_MANAGER"), inArray(messages.status, ["QUEUED", "SENDING"]))).limit(1);
    if (pending.length) return { status: "WAIT", reason: "Waiting for escalation emails to go first" };
  }
  if (MANAGER_KINDS.has(m.kind)) return null;
  if (await isSuppressed(q, m.to, m.runId)) return { status: "SUPPRESSED", reason: "Recipient asked not to be emailed" };
  if (inv && m.feeInBody != null && m.feeInBody > inv.maxFeeSnapshot) {
    return { status: "BLOCKED", reason: `Email states ₹${m.feeInBody}, above the approved maximum — blocked` };
  }
  if (inv?.finalStatus) {
    const sameDecision = FINAL_NOTICES.has(m.kind) && m.invitationVersion != null && m.invitationVersion === inv.finalVersion;
    // The manager's reply on an escalation is the one email allowed after closing, and only once she has decided.
    const managerDecision = m.kind === "ESCALATION_DECISION" && inv.finalStatus === "ESCALATED" && inv.escalationDecidedAt != null;
    if (!sameDecision && !managerDecision) return { status: "BLOCKED", reason: "Invitation already closed" };
  }
  return null;
}

/** Claim a batch of queued messages so concurrent dispatchers never send the same row twice. */
async function claim(limit: number, runId?: string, skip: string[] = []): Promise<Message[]> {
  const db = await getDb();
  const stale = new Date(realNow() - 2 * 60_000);
  // Rows stuck in SENDING (a function that died mid-send) go back to the queue. Judged by when they were claimed —
  // never by when they were queued, which would also catch a row another dispatcher is sending right now. The
  // retry then checks with the provider whether the first attempt went out (see alreadySent below).
  await db.update(messages).set({ status: "QUEUED" }).where(and(eq(messages.status, "SENDING"),
    or(lt(messages.claimedAt, stale), and(isNull(messages.claimedAt), lt(messages.createdAt, stale)))));
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(messages)
      .where(and(eq(messages.status, "QUEUED"), runId ? eq(messages.runId, runId) : undefined, skip.length ? notInArray(messages.id, skip) : undefined))
      .orderBy(asc(messages.createdAt), asc(messages.id))
      .limit(limit)
      .for("update", { skipLocked: true });
    if (!rows.length) return [];
    await tx.update(messages).set({ status: "SENDING", claimedAt: new Date(realNow()), attempts: sql`${messages.attempts} + 1` }).where(inArray(messages.id, rows.map((r) => r.id)));
    return rows;
  });
}

/** Real sending stops claiming new mail after this long, so a 60 s serverless call never dies mid-batch. */
const SEND_BUDGET_MS = 30_000;
const CHUNK = 8;

export async function dispatchOutbox(opts: { runId?: string; limit?: number } = {}): Promise<{ sent: number; failed: number; blocked: number }> {
  const transport = await getTransport();
  const stats = { sent: 0, failed: 0, blocked: 0 };
  const started = Date.now();
  const limit = opts.limit ?? 100;
  // Small chunks for real email: whatever isn't claimed stays QUEUED for the next tick instead of sitting in SENDING.
  const chunk = transport.name === "console" ? limit : CHUNK;
  // A message tried in this pass (e.g. a temporary Gmail error sent it back to QUEUED) waits for the next pass,
  // instead of burning all its attempts within a second.
  const tried: string[] = [];
  for (let done = 0; done < limit && Date.now() - started < SEND_BUDGET_MS;) {
    const batch = await claim(Math.min(chunk, limit - done), opts.runId, tried);
    if (!batch.length) break;
    done += batch.length;
    tried.push(...batch.map((m) => m.id));
    await sendBatch(batch, transport, stats);
  }
  return stats;
}

async function sendBatch(batch: Message[], transport: Awaited<ReturnType<typeof getTransport>>, stats: { sent: number; failed: number; blocked: number }) {
  const db = await getDb();
  const delay = transport.name !== "console" ? Math.ceil(1000 / Math.max(1, settings.sendRatePerSecond)) : 0;
  for (const m of batch) {
    let real = false; // only mail that really goes through the provider is paced; simulated test addresses are instant
    const g = await guard(db, m);
    if (g?.status === "WAIT") {
      await db.update(messages).set({ status: "QUEUED", attempts: m.attempts }).where(eq(messages.id, m.id));
      continue;
    }
    if (g) {
      stats.blocked++;
      await db.update(messages).set({ status: g.status, lastError: g.reason }).where(eq(messages.id, m.id));
      if (m.runId) await recordEvent(db, { runId: m.runId, invitationId: m.invitationId, at: new Date(realNow()), type: `EMAIL_${g.status}`, explanation: `${m.kind} email to ${m.to} was not sent: ${g.reason}.`, detail: { messageId: m.id } });
      continue;
    }
    try {
      const headers: Record<string, string> = { "Message-ID": m.rfcMessageId ?? newMessageId(), "X-Glowleaf-Kind": m.kind, "X-Glowleaf-Message": m.id };
      // Follow-ups to a creator continue the invitation's thread (Gmail needs the threadId plus In-Reply-To/References).
      const prev = m.invitationId && !MANAGER_KINDS.has(m.kind) ? await lastInThread(m.invitationId, m.to) : null;
      const inReplyTo = m.inReplyTo ?? prev?.rfcMessageId ?? null;
      if (inReplyTo) Object.assign(headers, { "In-Reply-To": inReplyTo, References: inReplyTo });
      const out = {
        to: m.to, from: m.from, replyTo: m.replyTo, subject: m.subject, text: m.textBody,
        html: m.kind === "SUMMARY" ? null : m.htmlBody || null, idempotencyKey: m.idempotencyKey, headers, threadId: prev?.providerThreadId ?? undefined,
      };
      const via = isTestAddress(m.to) ? consoleTransport : transport;
      real = via !== consoleTransport;
      // A retry of a row that was already claimed once: the first attempt may have gone out before the function died.
      const earlier = m.attempts > 0 && via.findSent ? await via.findSent(out) : null; // an error retries later, never resends blind
      if (earlier) log.info("found earlier send; not sending again", { messageId: m.id, kind: m.kind });
      const res = earlier ?? (await via.send(out));
      const sentAt = new Date(realNow());
      await db.update(messages).set({
        status: res.simulated ? "SIMULATED" : "SENT", providerId: res.providerId ?? null, sentAt, lastError: null,
        ...(res.threadId ? { providerThreadId: res.threadId } : {}), ...(res.rfcMessageId ? { rfcMessageId: res.rfcMessageId } : {}),
      }).where(eq(messages.id, m.id));
      stats.sent++;
      if (m.kind === "INVITE" && m.invitationId) await onInviteSent(m.invitationId);
    } catch (err) {
      const retryable = err instanceof SendError ? err.retryable : true;
      const giveUp = !retryable || m.attempts + 1 >= MAX_ATTEMPTS;
      await db.update(messages).set({ status: giveUp ? "FAILED" : "QUEUED", lastError: String(err).slice(0, 500) }).where(eq(messages.id, m.id));
      log.warn("send failed", { messageId: m.id, kind: m.kind, retryable, giveUp, err: String(err).slice(0, 200) });
      if (giveUp) {
        stats.failed++;
        if (m.kind === "INVITE" && m.invitationId) await onInviteFailed(m.invitationId, String(err));
      }
    }
    if (delay && real) await sleep(delay);
  }
}

/** The newest email already sent to this creator for this invitation (to thread the next one onto it). */
async function lastInThread(invitationId: string, to: string) {
  const db = await getDb();
  const [row] = await db.select({ rfcMessageId: messages.rfcMessageId, providerThreadId: messages.providerThreadId }).from(messages)
    .where(and(eq(messages.invitationId, invitationId), inArray(messages.status, ["SENT", "SIMULATED"]), sql`lower(${messages.to}) = ${to.toLowerCase()}`))
    .orderBy(desc(messages.sentAt)).limit(1);
  return row ?? null;
}

/** PENDING_SEND -> WAIT_INITIAL once the invite is out; starts the reminder clock. */
async function onInviteSent(invitationId: string) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [inv] = await tx.select().from(invitations).where(eq(invitations.id, invitationId)).for("update");
    if (!inv || inv.state !== "PENDING_SEND") return;
    const [run] = await tx.select().from(runs).where(eq(runs.id, inv.runId));
    const now = realNow() + run.clockOffsetSeconds * 1000;
    const patch = markInviteSent(toEngine(inv), now);
    await tx.update(invitations).set({ ...toRowPatch(patch), version: inv.version + 1, updatedAt: new Date(realNow()) }).where(eq(invitations.id, inv.id));
    await settleTimers(tx, run, inv.id, now);
  });
}

async function onInviteFailed(invitationId: string, error: string) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [inv] = await tx.select().from(invitations).where(eq(invitations.id, invitationId)).for("update");
    if (!inv || inv.finalStatus) return;
    const [run] = await tx.select().from(runs).where(eq(runs.id, inv.runId));
    const now = new Date(realNow() + run.clockOffsetSeconds * 1000);
    await tx.update(invitations).set({ state: "NO_RESPONSE", finalStatus: "NO_RESPONSE", reasonCode: "NO_RESPONSE_SEND_FAILED", finalFee: null, pendingFee: null, finalizedAt: now, finalVersion: inv.version + 1, nextCheckAt: null, version: inv.version + 1 }).where(eq(invitations.id, inv.id));
    await recordEvent(tx, { runId: inv.runId, invitationId: inv.id, at: now, type: "SEND_FAILED", fromState: inv.state, toState: "NO_RESPONSE", explanation: "The invitation email could not be sent. Marked as no response.", detail: { error: error.slice(0, 300) } });
  });
}
