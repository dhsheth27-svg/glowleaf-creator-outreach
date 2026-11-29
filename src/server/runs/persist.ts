import { and, eq, isNull, ne } from "drizzle-orm";
import { renderCreatorEmail, renderEscalation } from "@/core/email/templates";
import { isFinal, type Decision } from "@/core/engine/states";
import { evaluateTimers } from "@/core/engine/timers";
import { engineConfig, settings } from "../config";
import { env } from "../env";
import type { Q } from "../db/client";
import { events, invitations, runCreators, runs, suppressions, type Invitation, type Run, type RunCreator } from "../db/schema";
import { cancelQueued, queue, replyAddress } from "../email/outbox";
import { invitationContext, toEngine, toRowPatch } from "./model";

// Writes an engine decision to the database in the caller's transaction (SPEC §11.5 step 1).

let eventSeq = 0;

export async function recordEvent(q: Q, e: {
  runId: string; invitationId?: string | null; at: Date; type: string; explanation: string;
  fromState?: string | null; toState?: string | null; detail?: unknown;
}) {
  await q.insert(events).values({
    runId: e.runId, invitationId: e.invitationId ?? null, at: e.at, seq: ++eventSeq % 1_000_000_000, type: e.type,
    fromState: e.fromState ?? null, toState: e.toState ?? null, detail: e.detail ?? null, explanation: e.explanation,
  });
}

export type ApplyExtras = {
  /** The creator's own words, for the escalation email. */
  creatorWords?: string;
  /** Message-ID of the creator's latest email, to thread our reply. */
  inReplyTo?: string | null;
  sourceInboundId?: string | null;
};

export async function applyDecision(
  q: Q,
  ctx: { run: Run; inv: Invitation; creator: RunCreator },
  decision: Decision,
  nowMs: number,
  extras: ApplyExtras = {},
  opts: { settle?: boolean } = {},
) {
  const { run, inv, creator } = ctx;
  const now = new Date(nowMs);
  const patch = decision.patch;
  const becameFinal = patch.state !== undefined && isFinal(patch.state) && patch.finalStatus !== inv.finalStatus;
  const version = inv.version + 1;

  // Cancellations first, so a final decision can't be undercut by an older queued email.
  if (decision.actions.some((a) => a.type === "CANCEL_QUEUED_CREATOR_EMAILS" || a.type === "SUPPRESS_ADDRESS")) {
    await cancelQueued(q, { invitationId: inv.id });
  }

  const escalation = decision.actions.find((a) => a.type === "EMAIL_MANAGER_ESCALATION");
  const row: Partial<Invitation> = {
    ...toRowPatch(patch),
    ...(becameFinal ? { finalizedAt: now, finalVersion: version, nextCheckAt: null } : {}),
    ...(escalation && escalation.type === "EMAIL_MANAGER_ESCALATION" ? { escalatedAt: now, escalationItems: escalation.items } : {}),
    version,
    updatedAt: now,
  };
  if (Object.keys(patch).length || decision.actions.length) {
    await q.update(invitations).set(row).where(eq(invitations.id, inv.id));
  }

  const after: Invitation = { ...inv, ...row } as Invitation;
  let seq = inv.outboundCount;
  for (const a of decision.actions) {
    if (a.type === "EMAIL_CREATOR") {
      seq++;
      const email = renderCreatorEmail(invitationContext(after, creator), a.spec);
      await queue(q, {
        runId: run.id, invitationId: inv.id, kind: a.spec.kind, to: creator.email, from: settings.emailFrom,
        replyTo: replyAddress(inv.replyToken), subject: email.subject, textBody: email.text, htmlBody: email.html,
        feeInBody: email.feeInBody, idempotencyKey: `${inv.id}:${a.spec.kind}:${seq}`, inReplyTo: extras.inReplyTo ?? null,
        invitationVersion: version,
      });
    } else if (a.type === "EMAIL_MANAGER_ESCALATION") {
      const email = renderEscalation({
        inviteId: inv.inviteId, creatorName: creator.name, creatorEmail: creator.email, campaign: inv.campaign, product: inv.product,
        deliverables: inv.deliverables, postDeadline: inv.postDeadline, standardFee: inv.standardFeeSnapshot, maxFee: inv.maxFeeSnapshot,
        items: a.items, quotes: a.quotes, creatorWords: extras.creatorWords ?? "", negotiation: a.negotiation, creatorWasNotified: a.creatorNotified,
        dashboardUrl: env.APP_BASE_URL ? `${env.APP_BASE_URL.replace(/\/$/, "")}/runs/${run.id}#escalations` : null,
      });
      await queue(q, {
        runId: run.id, invitationId: inv.id, kind: "ESCALATION_MANAGER", to: inv.managerEmail, from: settings.emailFrom, replyTo: null,
        subject: email.subject, textBody: email.text, htmlBody: email.html, feeInBody: null, idempotencyKey: `${inv.id}:ESCALATION_MANAGER`,
        invitationVersion: version,
      });
    } else if (a.type === "SUPPRESS_ADDRESS") {
      await suppress(q, run, inv, creator, nowMs, extras.sourceInboundId ?? null);
    }
  }

  for (const e of decision.events) {
    await recordEvent(q, { runId: run.id, invitationId: inv.id, at: now, type: e.type, fromState: e.fromState, toState: e.toState, explanation: e.explanation, detail: e.detail });
  }

  if (opts.settle !== false) await settleTimers(q, run, inv.id, nowMs);
}

/** Opt-out: never email this address again in scope; close its other open invitations quietly (SPEC §9.4 P3b). */
async function suppress(q: Q, run: Run, inv: Invitation, creator: RunCreator, nowMs: number, sourceInboundId: string | null) {
  const global = settings.suppressionScope === "global";
  await q.insert(suppressions).values({ emailNorm: creator.emailNorm, runId: global ? null : run.id, reason: "opt_out", sourceInboundId }).onConflictDoNothing();
  await cancelQueued(q, { to: creator.email, runId: global ? null : run.id });

  const others = await q
    .select({ inv: invitations, run: runs })
    .from(invitations)
    .innerJoin(runCreators, eq(runCreators.id, invitations.creatorRef))
    .innerJoin(runs, eq(runs.id, invitations.runId))
    .where(and(eq(runCreators.emailNorm, creator.emailNorm), ne(invitations.id, inv.id), isNull(invitations.finalStatus), global ? eq(runs.status, "RUNNING") : eq(invitations.runId, run.id)))
    .for("update");
  for (const o of others) {
    const at = new Date(o.run.id === run.id ? nowMs : Date.now() + o.run.clockOffsetSeconds * 1000);
    await q.update(invitations).set({
      state: "DECLINED", finalStatus: "DECLINED", reasonCode: "DECLINED_OPT_OUT_OTHER_INVITATION", finalFee: null, pendingFee: null,
      finalizedAt: at, finalVersion: o.inv.version + 1, nextCheckAt: null, version: o.inv.version + 1, updatedAt: at,
    }).where(eq(invitations.id, o.inv.id));
    await recordEvent(q, {
      runId: o.inv.runId, invitationId: o.inv.id, at, type: "OPTED_OUT_ELSEWHERE", fromState: o.inv.state, toState: "DECLINED",
      explanation: `The creator asked not to be emailed (on ${inv.inviteId}). Closed with no further emails.`,
    });
  }
}

/** Apply anything already due and store when this invitation next needs attention. */
export async function settleTimers(q: Q, run: Run, invitationId: string, nowMs: number) {
  for (let i = 0; i < 4; i++) {
    const [inv] = await q.select().from(invitations).where(eq(invitations.id, invitationId));
    if (!inv) return;
    if (inv.finalStatus) {
      if (inv.nextCheckAt) await q.update(invitations).set({ nextCheckAt: null }).where(eq(invitations.id, inv.id));
      return;
    }
    const r = evaluateTimers(toEngine(inv), nowMs, engineConfig(), run.hardDeadlineAt.getTime());
    if (Object.keys(r.patch).length || r.actions.length) {
      const [creator] = await q.select().from(runCreators).where(eq(runCreators.id, inv.creatorRef));
      await applyDecision(q, { run, inv, creator }, r, nowMs, {}, { settle: false });
      continue;
    }
    const next = r.nextCheckAt == null ? null : new Date(r.nextCheckAt);
    if (next?.getTime() !== inv.nextCheckAt?.getTime()) await q.update(invitations).set({ nextCheckAt: next }).where(eq(invitations.id, inv.id));
    return;
  }
}

export async function loadInvitationForUpdate(q: Q, invitationId: string) {
  const [inv] = await q.select().from(invitations).where(eq(invitations.id, invitationId)).for("update");
  if (!inv) return null;
  const [creator] = await q.select().from(runCreators).where(eq(runCreators.id, inv.creatorRef));
  const [run] = await q.select().from(runs).where(eq(runs.id, inv.runId));
  return { inv, creator, run };
}
