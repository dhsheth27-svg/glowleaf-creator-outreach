import { after } from "next/server";
import { pollGmail } from "../email/gmail";
import { and, asc, eq, isNull, lte, or } from "drizzle-orm";
import { evaluateTimers } from "@/core/engine/timers";
import { realNow } from "../clock";
import { engineConfig, settings } from "../config";
import { getDb } from "../db/client";
import { invitations, runCreators, runs, summaries } from "../db/schema";
import { dispatchOutbox } from "../email/outbox";
import { log } from "../log";
import { checkRunCompletion, retryFailedSummaries } from "../runs/finalize";
import { toEngine } from "../runs/model";
import { applyDecision, recordEvent } from "../runs/persist";

// SPEC §14: one idempotent tick, reached three ways (QStash, the cron pinger, and lazily from status reads).

export async function tickRun(runId: string): Promise<{ processed: number; complete: boolean }> {
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!run) return { processed: 0, complete: false };
  await db.update(runs).set({ lastTickAt: new Date(realNow()) }).where(eq(runs.id, runId));
  if (run.status === "COMPLETE") return { processed: 0, complete: true };

  const now = realNow() + run.clockOffsetSeconds * 1000;
  const pastCutoff = now >= run.hardDeadlineAt.getTime();
  const due = await db.select({ id: invitations.id }).from(invitations)
    .where(and(eq(invitations.runId, runId), isNull(invitations.finalStatus), pastCutoff ? undefined : or(lte(invitations.nextCheckAt, new Date(now)), isNull(invitations.nextCheckAt))))
    .orderBy(asc(invitations.sortOrder));

  let processed = 0;
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      const [inv] = await tx.select().from(invitations).where(eq(invitations.id, id)).for("update", { skipLocked: true });
      if (!inv || inv.finalStatus) return;
      const r = evaluateTimers(toEngine(inv), now, engineConfig(), run.hardDeadlineAt.getTime());
      if (!Object.keys(r.patch).length && !r.actions.length) {
        await tx.update(invitations).set({ nextCheckAt: r.nextCheckAt == null ? null : new Date(r.nextCheckAt) }).where(eq(invitations.id, id));
        return;
      }
      const [creator] = await tx.select().from(runCreators).where(eq(runCreators.id, inv.creatorRef));
      await applyDecision(tx, { run, inv, creator }, r, now);
      processed++;
    });
  }

  await dispatchOutbox({ runId });
  let complete = await checkRunCompletion(runId);

  // Alarm: the summary must be out before SUMMARY_DEADLINE (SPEC §13.3).
  if (!complete && now >= run.startedAt.getTime() + settings.summaryDeadlineMs) {
    const sent = await db.select({ id: summaries.id }).from(summaries).where(eq(summaries.runId, runId)).limit(1);
    if (!sent.length) {
      log.error("summary deadline passed; forcing completion", { runId });
      await recordEvent(db, { runId, at: new Date(now), type: "ALERT", explanation: "Summary deadline reached; closing anything still open and sending now." });
    }
    await retryFailedSummaries(runId);
    complete = await checkRunCompletion(runId);
  }
  return { processed, complete };
}

/** Every running run, plus any queued mail without a run (validation emails). */
export async function tickAll(): Promise<{ runs: number; processed: number }> {
  await pollInbox();
  const db = await getDb();
  const running = await db.select({ id: runs.id }).from(runs).where(eq(runs.status, "RUNNING")).orderBy(asc(runs.startedAt)).limit(200);
  let processed = 0;
  for (const r of running) {
    try {
      processed += (await tickRun(r.id)).processed;
    } catch (err) {
      log.error("tick failed for run", { runId: r.id, err: String(err).slice(0, 300) });
    }
  }
  await dispatchOutbox();
  return { runs: running.length, processed };
}

/** New replies in the connected Gmail inbox go through the reply pipeline before timers run (throttled inside). */
async function pollInbox() {
  try {
    await pollGmail();
  } catch (err) {
    log.warn("inbox poll failed", { err: String(err).slice(0, 200) });
  }
}

let lastHeartbeat = 0;
/**
 * Moves every running run forward, at most once per 30 s per server instance. Called after any page view, health
 * check or keyless cron ping, so reminders, closes and summaries happen on time even when nobody opens the run.
 * Safe in public: it only does work that is already due (the same as a status read).
 */
export async function heartbeat(): Promise<{ runs: number; processed: number } | null> {
  if (Date.now() - lastHeartbeat < 30_000) return null;
  lastHeartbeat = Date.now();
  try {
    return await tickAll();
  } catch (err) {
    log.error("heartbeat failed", { err: String(err).slice(0, 300) });
    return null;
  }
}
export const resetHeartbeatForTests = () => void (lastHeartbeat = 0);

/** Runs the heartbeat after the response is sent, so it never slows the page. */
export function heartbeatSoon() {
  try {
    after(async () => void (await heartbeat()));
  } catch {
    // Outside a request (tests, scripts): nothing to do.
  }
}

/** Lazy tick from status reads: at most once per 15 seconds per run. */
export async function lazyTick(runId: string) {
  const db = await getDb();
  const [run] = await db.select({ last: runs.lastTickAt, status: runs.status }).from(runs).where(eq(runs.id, runId));
  if (!run || run.status === "COMPLETE") return;
  if (run.last && realNow() - run.last.getTime() < 15_000) return;
  await pollInbox();
  await tickRun(runId);
}
