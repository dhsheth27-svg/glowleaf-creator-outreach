import { formatINR } from "../money/normalize";
import type { CreatorEmailSpec, ClarifyVariant, ReminderStage } from "../email/templates";
import type { ReplyInterpretation } from "../reply/types";
import { escalationReason, type ReasonCode } from "./reasons";
import {
  isFinal, offerOnTable,
  type Action, type Decision, type EngineConfig, type EngineInvitation, type EscalationItem, type FinalState, type State,
} from "./states";

// SPEC §9: the negotiation engine. Pure: (invitation, merged reply, config, now) -> state patch + emails + audit events.
// Plain code decides every fee and status; nothing here can offer, confirm or write a fee above maxFee.

export type DecideContext = { now: number; config: EngineConfig; summarySent: boolean };

type Draft = {
  inv: EngineInvitation;
  ctx: DecideContext;
  patch: Partial<EngineInvitation>;
  actions: Action[];
  events: Decision["events"];
};

const cap = (inv: EngineInvitation, fee: number) => Math.min(fee, inv.maxFee);

function stateNow(d: Draft): State {
  return (d.patch.state ?? d.inv.state) as State;
}

function event(d: Draft, type: string, explanation: string, detail?: Record<string, unknown>) {
  d.events.push({ type, fromState: d.inv.state, toState: stateNow(d), explanation, ...(detail ? { detail } : {}) });
}

/** Queue a creator email unless the anti-loop guard says we've written too often. Returns false when blocked. */
function emailCreator(d: Draft, spec: CreatorEmailSpec): boolean {
  const count = d.patch.outboundCount ?? d.inv.outboundCount;
  if (count >= d.ctx.config.maxOutboundPerInvitation) return false;
  // Defence in depth: no email may state a fee above the maximum (SPEC §23.1).
  const stated = "fee" in spec ? spec.fee : null;
  if (stated != null && stated > d.inv.maxFee) throw new Error("Engine tried to state a fee above the maximum");
  d.actions.push({ type: "EMAIL_CREATOR", spec });
  d.patch.outboundCount = count + 1;
  d.patch.lastOutboundAt = d.ctx.now;
  return true;
}

function finalize(d: Draft, status: FinalState, reason: ReasonCode, fee: number | null = null) {
  if (fee != null && fee > d.inv.maxFee) throw new Error("Engine tried to confirm above the maximum");
  d.patch.state = status;
  d.patch.finalStatus = status;
  d.patch.reasonCode = reason;
  d.patch.finalFee = status === "CONFIRMED" ? fee : null;
  d.patch.pendingFee = null;
}

/** Ran out of emails while still negotiating with a creator who replied: close instead (SPEC §9.4 loop guard). */
function loopGuard(d: Draft) {
  d.actions = d.actions.filter((a) => a.type !== "EMAIL_CREATOR");
  finalize(d, "DECLINED", "DECLINED_LOOP_GUARD");
  event(d, "LOOP_GUARD", `Reached the limit of ${d.ctx.config.maxOutboundPerInvitation} emails without agreement. Closed with no further emails.`);
}

function negotiationNote(inv: EngineInvitation, named: number | null): string {
  const offer = offerOnTable(inv);
  const base = inv.counterUsed
    ? `No fee agreed yet. We had countered at ${formatINR(inv.currentOffer)}.`
    : `No fee agreed yet. Offer on the table: ${formatINR(offer)}${offer === inv.standardFee ? " (standard fee)" : ""}.`;
  if (named == null) return base;
  return `${base} Creator also proposed ${formatINR(named)}, ${named <= inv.maxFee ? "within" : "above"} the maximum.`;
}

function escalate(d: Draft, items: EscalationItem[], quotes: string[], named: number | null, notifyCreator: boolean, why: string) {
  finalize(d, "ESCALATED", escalationReason(items[0]));
  if (notifyCreator) emailCreator(d, { kind: "ESCALATION_HOLD", items: items.filter((i): i is Exclude<EscalationItem, "CHANNEL"> => i !== "CHANNEL") });
  d.actions.push({ type: "EMAIL_MANAGER_ESCALATION", items, quotes, negotiation: negotiationNote(d.inv, named), creatorNotified: notifyCreator });
  event(d, "ESCALATED", why, { items });
}

function confirm(d: Draft, fee: number, reason: ReasonCode, why: string, acknowledgeQuestions: boolean) {
  finalize(d, "CONFIRMED", reason, fee);
  emailCreator(d, { kind: "CONFIRM", fee, acknowledgeQuestions });
  event(d, "CONFIRMED", why, { fee });
}

function clarifyOrClose(d: Draft, variant: ClarifyVariant, why: string, amount?: number) {
  if (d.inv.clarificationUsed) {
    finalize(d, "DECLINED", "DECLINED_UNCLEAR_TWICE");
    emailCreator(d, { kind: "UNCLEAR_CLOSE" });
    event(d, "DECLINED", `${why} We had already asked one clarifying question, so this is treated as a no.`);
    return;
  }
  const pending = amount != null && amount <= d.inv.maxFee ? amount : null;
  d.patch.state = "WAIT_CLARIFICATION";
  d.patch.clarificationUsed = true;
  d.patch.pendingFee = pending;
  const offer = pending ?? d.inv.currentOffer;
  if (!emailCreator(d, { kind: "CLARIFY", variant, fee: d.inv.currentOffer, ...(pending != null ? { amount: pending } : {}) })) return loopGuard(d);
  event(d, "CLARIFY", `${why} Asked one clarifying question.`, { variant, offerOnTable: offer });
}

function acceptReason(inv: EngineInvitation, fee: number): ReasonCode {
  if (fee < inv.standardFee) return "ACCEPTED_ASK_BELOW_STANDARD";
  if (inv.state === "WAIT_LOCK_IN" && inv.pendingFee === fee) return "ACCEPTED_LOCK_IN";
  if (inv.counterUsed && fee === inv.currentOffer && fee === inv.maxFee) return "ACCEPTED_MAX_AFTER_COUNTER";
  if (fee === inv.standardFee) return "ACCEPTED_STANDARD";
  return "ACCEPTED_ASK_WITHIN_MAX";
}

/** SPEC §9.3: the creator named a fee. */
function applyFee(d: Draft, r: ReplyInterpretation) {
  const inv = d.inv;
  const fee = r.fee!;
  let x = fee.amount!;
  const qs = r.questions.length > 0;
  const commits = fee.firm || r.accept;

  // Rule 10: free / barter
  if (x < 1) return escalate(d, ["BARTER"], [fee.raw], null, true, "Creator offered to work without a fee. Escalated to the manager.");

  // Rule 12 (currency part) first: "$12" must not become "did you mean ₹12,000?"
  if (fee.currency === "OTHER") return clarifyOrClose(d, "currency", `Creator named a fee in another currency (${fee.raw}).`);

  // Rule 11: shorthand on the wrong scale ("can do 12")
  if (x < 1000 && inv.standardFee >= 1000) {
    const scaled = x * 1000;
    if (scaled === offerOnTable(inv) && commits) {
      return confirm(d, scaled, acceptReason(inv, scaled), `Creator agreed to ${formatINR(scaled)} (written as "${fee.raw}"), the offer on the table. Confirmed.`, qs);
    }
    if (scaled <= inv.maxFee) return clarifyOrClose(d, "scale", `Creator wrote "${fee.raw}", which may mean ${formatINR(scaled)}.`, scaled);
    x = scaled; // even read generously it's above the maximum: handle as an over-max ask
  }

  // Rule 12: per item, GST. When even the bare figure is above the maximum we counter straight away.
  if (x <= inv.maxFee) {
    if (fee.basis === "per_item") return clarifyOrClose(d, "per_item", `Creator quoted ${formatINR(x)} per item, not a total.`, x);
    if (fee.plusGst) {
      if (d.ctx.config.gstPolicy === "escalate") return escalate(d, ["PAYMENT_TERMS"], [fee.raw], x, true, `Creator asked for ${formatINR(x)} plus GST. Escalated to the manager.`);
      if (d.ctx.config.gstPolicy === "clarify") return clarifyOrClose(d, "gst", `Creator asked for ${formatINR(x)} plus GST.`, x);
    }
  }

  // The X vs M logic
  if (x <= inv.maxFee) {
    const agreed = x < inv.standardFee && d.ctx.config.belowStandardPolicy === "standard" ? inv.standardFee : x;
    if (commits && !fee.rangeMin) {
      const where = x < inv.standardFee ? "below the standard fee" : x === inv.standardFee ? "the standard fee" : "within the maximum";
      return confirm(d, agreed, acceptReason(inv, agreed), `Creator asked ${formatINR(x)}, ${where}. Confirmed at ${formatINR(agreed)}.`, qs);
    }
    // Tentative: "could you do ~12k?" -> "We can do ₹12,000 — shall we lock it in?" (does not use the clarification)
    d.patch.state = "WAIT_LOCK_IN";
    d.patch.pendingFee = agreed;
    if (!emailCreator(d, { kind: "LOCK_IN_REQUEST", fee: agreed })) return loopGuard(d);
    return event(d, "LOCK_IN_REQUEST", `Creator floated ${fee.rangeMin ? `${formatINR(fee.rangeMin)}–${formatINR(fee.rangeMax ?? fee.rangeMin)}` : formatINR(x)}. Asked them to confirm ${formatINR(agreed)}.`, { pendingFee: agreed });
  }

  if (!inv.counterUsed) {
    d.patch.state = "WAIT_COUNTER";
    d.patch.counterUsed = true;
    d.patch.currentOffer = inv.maxFee;
    d.patch.pendingFee = null;
    if (!emailCreator(d, { kind: "COUNTER", fee: inv.maxFee })) return loopGuard(d);
    return event(d, "COUNTER", `Creator asked ${formatINR(x)}, above the ${formatINR(inv.maxFee)} maximum. Countered once at ${formatINR(inv.maxFee)}.`, { asked: x, counter: inv.maxFee });
  }

  finalize(d, "DECLINED", "DECLINED_OVER_MAX_AFTER_COUNTER");
  emailCreator(d, { kind: "DECLINE_OVER_MAX", fee: inv.maxFee });
  event(d, "DECLINED", `Creator still wants ${formatINR(x)} after our counter of ${formatINR(inv.maxFee)}. Politely declined.`, { asked: x });
}

/** SPEC §9.4: decide what to do with one incoming reply. */
export function decide(inv: EngineInvitation, r: ReplyInterpretation, ctx: DecideContext): Decision {
  const d: Draft = { inv, ctx, patch: {}, actions: [], events: [] };
  const done = (): Decision => ({ patch: d.patch, actions: d.actions, events: d.events });

  // P0: already final
  if (isFinal(inv.state)) {
    const postDecline =
      inv.state === "DECLINED" && inv.reasonCode === "DECLINED_OVER_MAX_AFTER_COUNTER" &&
      ctx.config.postDeclineAcceptPolicy === "confirm_max" && !ctx.summarySent && !r.isBounce && !r.isAutoReply && !r.optOut;
    const x = r.fee?.amount ?? null;
    if (postDecline && ((r.accept && x == null) || (x != null && x >= 1000 && x <= inv.maxFee && (r.fee!.firm || r.accept)))) {
      const fee = x ?? inv.maxFee;
      d.patch.state = "CONFIRMED";
      d.patch.finalStatus = "CONFIRMED";
      d.patch.finalFee = cap(inv, fee);
      d.patch.reasonCode = "ACCEPTED_MAX_AFTER_COUNTER";
      emailCreator(d, { kind: "CONFIRM", fee: cap(inv, fee), acknowledgeQuestions: false });
      event(d, "CONFIRMED", `After our polite no, the creator accepted ${formatINR(cap(inv, fee))}. Confirmed (post-decline policy).`);
      return done();
    }
    event(d, inv.state === "ESCALATED" ? "MESSAGE_ON_ESCALATED_THREAD" : "LATE_REPLY",
      inv.state === "ESCALATED" ? "Creator wrote again on an escalated thread. Logged for the manager; no email sent." : "Reply arrived after the invitation was closed. Logged; nothing changed.");
    return done();
  }

  // P1: bounce
  if (r.isBounce) {
    finalize(d, "NO_RESPONSE", "NO_RESPONSE_BOUNCED");
    d.actions.push({ type: "CANCEL_QUEUED_CREATOR_EMAILS" });
    event(d, "BOUNCED", "The creator's email address bounced. Marked as no response.");
    return done();
  }

  // P2: out-of-office / auto-reply — not a reply at all
  if (r.isAutoReply) {
    event(d, "AUTO_REPLY_IGNORED", "Automatic reply (e.g. out of office) ignored; timers keep running.");
    return done();
  }

  // Everything below is a real reply.
  d.patch.engaged = true;
  d.patch.lastInboundAt = ctx.now;

  // P3a / P3b: opt-out
  if (r.optOut) {
    d.actions.push({ type: "SUPPRESS_ADDRESS", reason: "opt_out" });
    d.actions.push({ type: "CANCEL_QUEUED_CREATOR_EMAILS" });
    if (r.alternateChannelOnly) {
      escalate(d, ["CHANNEL"], [], null, false, "Creator asked not to be emailed and to be contacted another way. Escalated to the manager; no email to the creator.");
    } else {
      finalize(d, "DECLINED", "DECLINED_OPT_OUT");
      event(d, "OPTED_OUT", "Creator asked not to be emailed again. Closed with no further emails to this address.");
    }
    return done();
  }

  // P4: out-of-scope requests — the manager's call; fee logic is not applied
  if (r.outOfScope.length) {
    const items = r.outOfScope.map((o) => o.type);
    escalate(d, items, r.outOfScope.map((o) => o.quote), r.fee?.amount ?? null, true,
      `Creator asked about ${items.map((i) => i.toLowerCase().replace(/_/g, " ")).join(", ")}, which the invitation doesn't cover. Escalated to the manager; nothing agreed or refused.`);
    return done();
  }

  // P5: outright decline
  if (r.decline) {
    finalize(d, "DECLINED", "DECLINED_BY_CREATOR");
    emailCreator(d, { kind: "DECLINE_THANKS" });
    event(d, "DECLINED", "Creator declined the invitation.");
    return done();
  }

  // P6: a fee was named
  if (r.fee && r.fee.amount != null) {
    applyFee(d, r);
    return done();
  }

  // P7: a clear yes to the one offer on the table
  if (r.accept) {
    const fee = offerOnTable(inv);
    const reason: ReasonCode =
      inv.state === "WAIT_LOCK_IN" ? "ACCEPTED_LOCK_IN"
      : inv.pendingFee != null && inv.state === "WAIT_CLARIFICATION" ? (fee < inv.standardFee ? "ACCEPTED_ASK_BELOW_STANDARD" : "ACCEPTED_ASK_WITHIN_MAX")
      : inv.counterUsed ? "ACCEPTED_MAX_AFTER_COUNTER"
      : "ACCEPTED_STANDARD";
    confirm(d, fee, reason, `Creator said yes to the offer on the table, ${formatINR(fee)}. Confirmed.`, r.questions.length > 0);
    return done();
  }

  const offer = offerOnTable(inv);
  const canAnswer = inv.infoAnswers < ctx.config.maxInfoAnswers;

  // P8: "WhatsApp me" without opting out of email
  if (r.alternateChannelOnly && canAnswer) {
    d.patch.state = "WAIT_AFTER_INFO";
    d.patch.infoAnswers = inv.infoAnswers + 1;
    if (!emailCreator(d, { kind: "CHANNEL_NOTE", fee: offer })) return (loopGuard(d), done());
    event(d, "CHANNEL_NOTE", `Creator asked to move to another channel. Explained we continue by email and restated ${formatINR(offer)}.`);
    return done();
  }

  // P9: only questions
  if (r.questions.length && !r.empty && canAnswer) {
    d.patch.state = "WAIT_AFTER_INFO";
    d.patch.infoAnswers = inv.infoAnswers + 1;
    if (!emailCreator(d, { kind: "INFO_ANSWER", fee: offer, topics: r.questions.map((q) => q.topic) })) return (loopGuard(d), done());
    event(d, "INFO_ANSWER", `Creator asked a question (${[...new Set(r.questions.map((q) => q.topic.toLowerCase()))].join(", ")}). Answered from the invitation and restated ${formatINR(offer)}.`);
    return done();
  }

  // P10: anything else is unclear
  clarifyOrClose(d, "default", r.empty ? "Reply had no readable text." : "Reply was unclear.");
  return done();
}

/** Reminder stage for the current wait state (used by timers). */
export function reminderStage(state: State, pendingFee: number | null): ReminderStage {
  if (state === "WAIT_LOCK_IN") return "lock_in";
  if (state === "WAIT_COUNTER") return "counter";
  if (state === "WAIT_CLARIFICATION") return pendingFee != null ? "lock_in" : "clarification";
  if (state === "WAIT_AFTER_INFO") return "after_info";
  return "initial";
}
