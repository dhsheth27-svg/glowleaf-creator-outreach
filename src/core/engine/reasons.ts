import type { OutOfScopeType } from "../reply/types";

// SPEC §9.2: reason codes, and the plain-English line the dashboard shows for each.

export const REASON_TEXT = {
  ACCEPTED_STANDARD: "Accepted the standard fee",
  ACCEPTED_ASK_WITHIN_MAX: "Asked for a fee within the approved maximum; agreed",
  ACCEPTED_ASK_BELOW_STANDARD: "Offered to work below the standard fee; agreed",
  ACCEPTED_LOCK_IN: "Confirmed the fee they had floated",
  ACCEPTED_MAX_AFTER_COUNTER: "Accepted our one counter-offer",
  DECLINED_BY_CREATOR: "Declined the invitation",
  DECLINED_OVER_MAX_AFTER_COUNTER: "Still wanted more than the maximum after our counter; politely declined",
  DECLINED_UNCLEAR_TWICE: "Reply was still unclear after one clarifying question; treated as a no",
  DECLINED_OPT_OUT: "Asked not to be emailed again; no further emails",
  DECLINED_OPT_OUT_OTHER_INVITATION: "Opted out on another invitation; no further emails",
  DECLINED_PREVIOUSLY_OPTED_OUT: "Had opted out earlier; not emailed",
  DECLINED_SILENT_AFTER_ENGAGEMENT: "Replied, then went silent after our follow-up",
  DECLINED_LOOP_GUARD: "Too many back-and-forth emails without agreement; closed",
  NO_RESPONSE_AFTER_REMINDER: "No reply after one reminder",
  NO_RESPONSE_BOUNCED: "Email bounced; the address can't receive mail",
  NO_RESPONSE_SEND_FAILED: "The invitation could not be sent",
  NO_RESPONSE_HARD_DEADLINE: "No reply before the two-hour cut-off",
  NO_RESPONSE_SILENT_AFTER_ENGAGEMENT: "Replied, then went silent after our follow-up",
  ESCALATED_EXCLUSIVITY: "Asked about exclusivity; needs the manager's decision",
  ESCALATED_AD_USAGE: "Asked about ad usage rights; needs the manager's decision",
  ESCALATED_CONTENT_REUSE: "Asked about reusing content; needs the manager's decision",
  ESCALATED_TERMS_CHANGE: "Asked to change the deliverables or deadline; needs the manager's decision",
  ESCALATED_PAYMENT_TERMS: "Asked about payment terms; needs the manager's decision",
  ESCALATED_BARTER: "Offered to work for free products; needs the manager's decision",
  ESCALATED_CHANNEL: "Asked to move off email; needs the manager's decision",
  ESCALATED_OTHER: "Asked for something the invitation doesn't cover; needs the manager's decision",
} as const;

export type ReasonCode = keyof typeof REASON_TEXT;

export function escalationReason(type: OutOfScopeType | "CHANNEL"): ReasonCode {
  if (type === "CHANNEL") return "ESCALATED_CHANNEL";
  if (type === "EXTRA_COSTS") return "ESCALATED_OTHER";
  return `ESCALATED_${type}` as ReasonCode;
}
