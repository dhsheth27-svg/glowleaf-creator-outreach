import type { InvitationContext } from "@/core/email/templates";
import type { ReasonCode } from "@/core/engine/reasons";
import type { EngineInvitation, State } from "@/core/engine/states";
import type { Invitation, RunCreator } from "../db/schema";

// Mapping between database rows and the pure engine's shapes.

const ms = (d: Date | null) => (d ? d.getTime() : null);
const date = (n: number | null | undefined) => (n == null ? null : new Date(n));

export function toEngine(row: Invitation): EngineInvitation {
  return {
    state: row.state as State,
    finalStatus: row.finalStatus as EngineInvitation["finalStatus"],
    finalFee: row.finalFee,
    reasonCode: row.reasonCode as ReasonCode | null,
    standardFee: row.standardFeeSnapshot,
    maxFee: row.maxFeeSnapshot,
    currentOffer: row.currentOffer,
    pendingFee: row.pendingFee,
    counterUsed: row.counterUsed,
    clarificationUsed: row.clarificationUsed,
    reminderSent: row.reminderSent,
    infoAnswers: row.infoAnswers,
    outboundCount: row.outboundCount,
    engaged: row.engaged,
    lastOutboundAt: ms(row.lastOutboundAt),
    reminderSentAt: ms(row.reminderSentAt),
    lastInboundAt: ms(row.lastInboundAt),
  };
}

/** Engine patch -> column values. */
export function toRowPatch(p: Partial<EngineInvitation>): Partial<Invitation> {
  const out: Partial<Invitation> = {};
  if (p.state !== undefined) out.state = p.state;
  if (p.finalStatus !== undefined) out.finalStatus = p.finalStatus;
  if (p.finalFee !== undefined) out.finalFee = p.finalFee;
  if (p.reasonCode !== undefined) out.reasonCode = p.reasonCode;
  if (p.currentOffer !== undefined) out.currentOffer = p.currentOffer;
  if (p.pendingFee !== undefined) out.pendingFee = p.pendingFee;
  if (p.counterUsed !== undefined) out.counterUsed = p.counterUsed;
  if (p.clarificationUsed !== undefined) out.clarificationUsed = p.clarificationUsed;
  if (p.reminderSent !== undefined) out.reminderSent = p.reminderSent;
  if (p.infoAnswers !== undefined) out.infoAnswers = p.infoAnswers;
  if (p.outboundCount !== undefined) out.outboundCount = p.outboundCount;
  if (p.engaged !== undefined) out.engaged = p.engaged;
  if (p.lastOutboundAt !== undefined) out.lastOutboundAt = date(p.lastOutboundAt);
  if (p.reminderSentAt !== undefined) out.reminderSentAt = date(p.reminderSentAt);
  if (p.lastInboundAt !== undefined) out.lastInboundAt = date(p.lastInboundAt);
  return out;
}

export function invitationContext(inv: Invitation, creator: RunCreator): InvitationContext {
  return {
    inviteId: inv.inviteId,
    creatorName: creator.name,
    niche: creator.niche,
    campaign: inv.campaign,
    product: inv.product,
    deliverables: inv.deliverables,
    postDeadline: inv.postDeadline,
  };
}

/** Plain-words stage for the dashboard ("Countered at ₹14,000 — waiting"). */
export function stageLabel(inv: Invitation, now: number): string {
  const inr = (n: number) => "₹" + new Intl.NumberFormat("en-IN").format(n);
  const mins = inv.nextCheckAt ? Math.max(0, Math.round((inv.nextCheckAt.getTime() - now) / 60000)) : null;
  const next = mins == null ? "" : inv.reminderSent ? ` — closes in ${mins} min if silent` : ` — reminder in ${mins} min`;
  switch (inv.state) {
    case "PENDING_SEND": return "Sending invitation";
    case "WAIT_INITIAL": return `Waiting for reply${next}`;
    case "WAIT_LOCK_IN": return `Asked to lock in ${inr(inv.pendingFee ?? inv.currentOffer)}${next}`;
    case "WAIT_COUNTER": return `Countered at ${inr(inv.currentOffer)} — waiting${next}`;
    case "WAIT_CLARIFICATION": return `Asked for clarification${next}`;
    case "WAIT_AFTER_INFO": return `Answered a question — waiting${next}`;
    case "CONFIRMED": return `Confirmed at ${inr(inv.finalFee ?? 0)}`;
    case "DECLINED": return "Declined";
    case "NO_RESPONSE": return "No response";
    case "ESCALATED": return `Escalated — ${(inv.escalationItems ?? []).map((i) => i.toLowerCase().replace(/_/g, " ")).join(", ") || "needs manager"}`;
    default: return inv.state;
  }
}
