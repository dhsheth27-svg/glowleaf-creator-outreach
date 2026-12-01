import { eq } from "drizzle-orm";
import { decide } from "@/core/engine/decide";
import { offerOnTable, type Decision } from "@/core/engine/states";
import { renderCreatorEmail, type CreatorEmailSpec } from "@/core/email/templates";
import { extractAmounts } from "@/core/money/normalize";
import { merge } from "@/core/reply/merge";
import { preprocess, type RawInbound } from "@/core/reply/preprocess";
import { rulesRead } from "@/core/reply/rules";
import type { ReplyInterpretation } from "@/core/reply/types";
import { realNow } from "../clock";
import { engineConfig, settings } from "../config";
import { getDb } from "../db/client";
import { inboundEmails, invitations, runCreators, runs, summaries } from "../db/schema";
import { dispatchOutbox } from "../email/outbox";
import { routeInbound, type Route } from "../email/routing";
import { classify } from "../llm/classifier";
import { log } from "../log";
import { checkRunCompletion } from "./finalize";
import { invitationContext, toEngine } from "./model";
import { applyDecision, loadInvitationForUpdate, recordEvent } from "./persist";

// SPEC §10: one pipeline for real inbound email and the simulator.

export type InboundInput = RawInbound & {
  source: "resend" | "simulator" | "gmail";
  providerEmailId?: string | null;
  rfcMessageId?: string | null;
  to: string[];
  cc: string[];
  /** Simulator: the invitation is known, skip routing. */
  invitationId?: string;
  /** Webhook bounce events about our outbound message. */
  forceBounce?: boolean;
};

export type InboundResult =
  | { ok: true; duplicate: true }
  | { ok: true; duplicate: false; routed: false; inboundId: string }
  | {
      ok: true; duplicate: false; routed: true; inboundId: string; runId: string; invitationId: string; inviteId: string;
      interpretation: ReplyInterpretation; classifierSource: "llm+rules" | "rules_only";
      previousState: string; newState: string; status: string; finalFee: number | null; explanation: string;
      emailsQueued: { kind: string; to: string; subject: string; text: string }[]; runComplete: boolean;
    };

const LAST_ASK: Record<string, string> = {
  PENDING_SEND: "we made our initial offer", WAIT_INITIAL: "we made our initial offer", WAIT_COUNTER: "we countered with our best offer",
  WAIT_LOCK_IN: "we asked them to confirm the fee they floated", WAIT_CLARIFICATION: "we asked a clarifying question",
  WAIT_AFTER_INFO: "we answered their question and restated the offer",
};

export async function processInbound(input: InboundInput): Promise<InboundResult> {
  const db = await getDb();
  const [row] = await db.insert(inboundEmails).values({
    providerEmailId: input.providerEmailId ?? null, rfcMessageId: input.rfcMessageId ?? null, source: input.source,
    fromEmail: input.from, toEmails: input.to, ccEmails: input.cc, subject: input.subject, textRaw: input.text, htmlRaw: input.html,
    headers: input.headers, attachments: input.attachments, receivedAt: new Date(realNow()),
  }).onConflictDoNothing().returning();
  if (!row) return { ok: true, duplicate: true };

  const route: Route = input.invitationId
    ? { invitationId: input.invitationId, method: "reply_token", senderMatchesCreator: null }
    : await routeInbound(db, input);
  if (!route.invitationId) {
    await db.update(inboundEmails).set({ routingMethod: "unrouted", outcome: "Unmatched: no invitation found", processedAt: new Date(realNow()) }).where(eq(inboundEmails.id, row.id));
    return { ok: true, duplicate: false, routed: false, inboundId: row.id };
  }

  // Read the message outside the transaction (the LLM call can take seconds).
  const [snap] = await db.select({ inv: invitations, c: runCreators }).from(invitations).innerJoin(runCreators, eq(runCreators.id, invitations.creatorRef)).where(eq(invitations.id, route.invitationId));
  const senderMatches = route.senderMatchesCreator ?? snap.c.emailNorm === (input.from.match(/<([^>]+)>/)?.[1] ?? input.from).trim().toLowerCase();
  const pre = preprocess(input, snap.inv.threadSubject);
  const terms = { campaign: snap.inv.campaign, product: snap.inv.product, deliverables: snap.inv.deliverables, postDeadline: snap.inv.postDeadline };
  const rules = rulesRead(pre.stripped, terms);
  let llm = null;
  if (pre.stripped && !pre.isBounce && !input.forceBounce) {
    try {
      llm = await classify(pre.stripped, { ...terms, offerOnTable: offerOnTable(toEngine(snap.inv)), lastAsk: LAST_ASK[snap.inv.state] ?? "we made our initial offer" });
    } catch (err) {
      log.warn("classifier failed; using rules only", { err: String(err).slice(0, 200) });
    }
  }
  const merged = merge({
    rules, llm, amounts: extractAmounts(pre.stripped), isBounce: pre.isBounce || Boolean(input.forceBounce),
    isAutoReply: pre.isAutoReply, empty: !pre.stripped && !pre.isBounce, text: pre.stripped, threshold: settings.threshold,
  });

  const result = await db.transaction(async (tx) => {
    const loaded = await loadInvitationForUpdate(tx, route.invitationId!);
    if (!loaded) throw new Error("Invitation vanished");
    const { inv, creator, run } = loaded;
    const now = realNow() + run.clockOffsetSeconds * 1000;
    const summarySent = (await tx.select({ id: summaries.id }).from(summaries).where(eq(summaries.runId, run.id)).limit(1)).length > 0;
    const decision: Decision = decide(toEngine(inv), merged, { now, config: engineConfig(), summarySent });
    if (!senderMatches) {
      decision.events.unshift({ type: "SENDER_MISMATCH_ACCEPTED", fromState: inv.state as never, toState: inv.state as never, explanation: `Reply came from ${input.from}, not the creator's address, but it answered our email directly, so it was accepted.` });
    }
    if (merged.injectionAttempt) {
      decision.events.push({ type: "INJECTION_FLAGGED", fromState: inv.state as never, toState: (decision.patch.state ?? inv.state) as never, explanation: "The message tried to instruct the system or claim special authority. Ignored; fee rules applied as normal." });
    }
    await applyDecision(tx, { run, inv, creator }, decision, now, { creatorWords: pre.stripped, inReplyTo: input.rfcMessageId ?? null, sourceInboundId: row.id });
    const [after] = await tx.select().from(invitations).where(eq(invitations.id, inv.id));
    const explanation = decision.events.filter((e) => e.type !== "SENDER_MISMATCH_ACCEPTED").map((e) => e.explanation).join(" ") || "No change.";
    await tx.update(inboundEmails).set({
      routedInvitationId: inv.id, routedRunId: run.id, routingMethod: route.method, senderMatchesCreator: senderMatches,
      strippedText: pre.stripped, isAutoReply: merged.isAutoReply, isBounce: merged.isBounce, rulesResult: rules, llmResult: llm,
      mergedResult: merged, classifierSource: llm ? "llm+rules" : "rules_only", outcome: explanation, processedAt: new Date(realNow()),
    }).where(eq(inboundEmails.id, row.id));
    const ctx = invitationContext(after, creator);
    const emailsQueued: { kind: string; to: string; subject: string; text: string }[] = decision.actions.flatMap((a) => {
      if (a.type !== "EMAIL_CREATOR") return [];
      const r = renderCreatorEmail(ctx, a.spec as CreatorEmailSpec);
      return [{ kind: a.spec.kind, to: creator.email, subject: r.subject, text: r.text }];
    });
    if (decision.actions.some((a) => a.type === "EMAIL_MANAGER_ESCALATION")) {
      emailsQueued.push({ kind: "ESCALATION_MANAGER", to: inv.managerEmail, subject: `ESCALATION [${inv.inviteId}]`, text: "(see messages)" });
    }
    return { run, inv, after, explanation, emailsQueued };
  });

  await dispatchOutbox({ runId: result.run.id });
  const runComplete = await checkRunCompletion(result.run.id);
  return {
    ok: true, duplicate: false, routed: true, inboundId: row.id, runId: result.run.id, invitationId: result.inv.id, inviteId: result.inv.inviteId,
    interpretation: merged, classifierSource: llm ? "llm+rules" : "rules_only", previousState: result.inv.state, newState: result.after.state,
    status: result.after.finalStatus ?? "IN_PROGRESS", finalFee: result.after.finalFee, explanation: result.explanation,
    emailsQueued: result.emailsQueued, runComplete,
  };
}

/** Record a note on the run's timeline (used by the webhook for events it can't route). */
export async function noteUnrouted(runId: string, explanation: string) {
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (run) await recordEvent(db, { runId, at: new Date(realNow() + run.clockOffsetSeconds * 1000), type: "NOTE", explanation });
}
