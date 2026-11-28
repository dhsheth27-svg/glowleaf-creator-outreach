import { formatINR } from "../money/normalize";
import { reminderStage } from "./decide";
import { isFinal, offerOnTable, type Action, type Decision, type EngineConfig, type EngineInvitation } from "./states";

// SPEC §9.6: silence, reminders and the two-hour cut-off. Pure: the run clock's `now` is passed in.

export type TimerResult = Decision & { nextCheckAt: number | null };

function silenceFinal(inv: EngineInvitation, config: EngineConfig) {
  if (!inv.engaged) return { status: "NO_RESPONSE" as const, reason: "NO_RESPONSE_AFTER_REMINDER" as const };
  return config.engagedSilenceStatus === "NO_RESPONSE"
    ? { status: "NO_RESPONSE" as const, reason: "NO_RESPONSE_SILENT_AFTER_ENGAGEMENT" as const }
    : { status: "DECLINED" as const, reason: "DECLINED_SILENT_AFTER_ENGAGEMENT" as const };
}

export function evaluateTimers(inv: EngineInvitation, now: number, config: EngineConfig, hardDeadlineAt: number): TimerResult {
  const none: TimerResult = { patch: {}, actions: [], events: [], nextCheckAt: null };
  if (isFinal(inv.state)) return none;

  const close = (status: "NO_RESPONSE" | "DECLINED", reason: string, type: string, explanation: string, actions: Action[] = []): TimerResult => ({
    patch: { state: status, finalStatus: status, reasonCode: reason as EngineInvitation["reasonCode"], finalFee: null, pendingFee: null },
    actions,
    events: [{ type, fromState: inv.state, toState: status, explanation }],
    nextCheckAt: null,
  });

  // Hard cut-off: everything still open is closed, quietly.
  if (now >= hardDeadlineAt) {
    const s = inv.engaged ? silenceFinal(inv, config) : { status: "NO_RESPONSE" as const, reason: "NO_RESPONSE_HARD_DEADLINE" as const };
    return close(s.status, s.reason, "HARD_DEADLINE", "Reached the two-hour cut-off without agreement. Closed with no further emails.", [{ type: "CANCEL_QUEUED_CREATOR_EMAILS" }]);
  }

  // Not sent yet: nothing to time except the cut-off.
  if (inv.state === "PENDING_SEND" || inv.lastOutboundAt == null) return { ...none, nextCheckAt: hardDeadlineAt };

  const sinceOutbound = now - inv.lastOutboundAt;
  const reminderIsLast = inv.reminderSent && inv.reminderSentAt != null && inv.reminderSentAt >= inv.lastOutboundAt;

  if (!inv.reminderSent) {
    const wait = inv.state === "WAIT_INITIAL" ? config.reminderAfterMs : config.followupWaitMs;
    if (sinceOutbound >= wait) {
      if (inv.outboundCount >= config.maxOutboundPerInvitation) {
        const s = silenceFinal(inv, config);
        return close(s.status, s.reason, "TIMER_FINALIZE", "No reply, and the email limit was reached. Closed with no further emails.");
      }
      const fee = offerOnTable(inv);
      return {
        patch: { reminderSent: true, reminderSentAt: now, lastOutboundAt: now, outboundCount: inv.outboundCount + 1 },
        actions: [{ type: "EMAIL_CREATOR", spec: { kind: "REMINDER", stage: reminderStage(inv.state, inv.pendingFee), fee } }],
        events: [{ type: "REMINDER", fromState: inv.state, toState: inv.state, explanation: `No reply for ${Math.round(sinceOutbound / 60000)} min. Sent the one reminder, restating ${formatINR(fee)}.` }],
        nextCheckAt: Math.min(now + config.finalizeAfterReminderMs, hardDeadlineAt),
      };
    }
    return { ...none, nextCheckAt: Math.min(inv.lastOutboundAt + wait, hardDeadlineAt) };
  }

  const wait = reminderIsLast ? config.finalizeAfterReminderMs : config.followupWaitMs;
  if (sinceOutbound >= wait) {
    const s = silenceFinal(inv, config);
    return close(s.status, s.reason, "TIMER_FINALIZE",
      s.status === "NO_RESPONSE" && !inv.engaged ? "No reply after the reminder. Marked as no response; not contacted again." : "Creator went silent after replying. Closed with no further emails.");
  }
  return { ...none, nextCheckAt: Math.min(inv.lastOutboundAt + wait, hardDeadlineAt) };
}

/** The invite went out: start the clock (SPEC §9.1 PENDING_SEND -> WAIT_INITIAL). */
export function markInviteSent(inv: EngineInvitation, now: number): Partial<EngineInvitation> {
  if (inv.state !== "PENDING_SEND") return {};
  return { state: "WAIT_INITIAL", lastOutboundAt: now, outboundCount: inv.outboundCount + 1, currentOffer: inv.standardFee };
}
