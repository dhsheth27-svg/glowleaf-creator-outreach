import type { CreatorEmailSpec } from "../email/templates";
import type { OutOfScopeType } from "../reply/types";
import type { ReasonCode } from "./reasons";

// SPEC §9.1. All times are epoch milliseconds on the run clock, passed in — never read here.

export const WAIT_STATES = ["PENDING_SEND", "WAIT_INITIAL", "WAIT_LOCK_IN", "WAIT_COUNTER", "WAIT_CLARIFICATION", "WAIT_AFTER_INFO"] as const;
export const FINAL_STATES = ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"] as const;
export type WaitState = (typeof WAIT_STATES)[number];
export type FinalState = (typeof FINAL_STATES)[number];
export type State = WaitState | FinalState;

export const isFinal = (s: State): s is FinalState => (FINAL_STATES as readonly string[]).includes(s);

export type EngineInvitation = {
  state: State;
  finalStatus: FinalState | null;
  finalFee: number | null;
  reasonCode: ReasonCode | null;
  standardFee: number;
  maxFee: number;
  currentOffer: number;
  pendingFee: number | null;
  counterUsed: boolean;
  clarificationUsed: boolean;
  reminderSent: boolean;
  infoAnswers: number;
  outboundCount: number;
  engaged: boolean;
  lastOutboundAt: number | null;
  reminderSentAt: number | null;
  lastInboundAt: number | null;
};

export type EngineConfig = {
  belowStandardPolicy: "accept_ask" | "standard";
  gstPolicy: "clarify" | "escalate" | "ignore";
  postDeclineAcceptPolicy: "stay_declined" | "confirm_max";
  engagedSilenceStatus: "DECLINED" | "NO_RESPONSE";
  maxOutboundPerInvitation: number;
  maxInfoAnswers: number;
  reminderAfterMs: number;
  followupWaitMs: number;
  finalizeAfterReminderMs: number;
};

export type EscalationItem = OutOfScopeType | "CHANNEL";

export type Action =
  | { type: "EMAIL_CREATOR"; spec: CreatorEmailSpec }
  | { type: "EMAIL_MANAGER_ESCALATION"; items: EscalationItem[]; quotes: string[]; negotiation: string; creatorNotified: boolean }
  /** Opt-out: suppress the address, close this creator's other open invitations, cancel queued mail to them. */
  | { type: "SUPPRESS_ADDRESS"; reason: string }
  | { type: "CANCEL_QUEUED_CREATOR_EMAILS" };

export type EngineEvent = {
  type: string;
  fromState: State;
  toState: State;
  explanation: string;
  detail?: Record<string, unknown>;
};

export type Decision = { patch: Partial<EngineInvitation>; actions: Action[]; events: EngineEvent[] };

/** SPEC §9.1: there is always exactly one offer on the table. */
export function offerOnTable(inv: Pick<EngineInvitation, "state" | "pendingFee" | "currentOffer">): number {
  if (inv.pendingFee != null && (inv.state === "WAIT_LOCK_IN" || inv.state === "WAIT_CLARIFICATION")) return inv.pendingFee;
  return inv.currentOffer;
}

/** A fresh invitation as created from the roster. */
export function newInvitation(standardFee: number, maxFee: number): EngineInvitation {
  return {
    state: "PENDING_SEND", finalStatus: null, finalFee: null, reasonCode: null, standardFee, maxFee,
    currentOffer: standardFee, pendingFee: null, counterUsed: false, clarificationUsed: false, reminderSent: false,
    infoAnswers: 0, outboundCount: 0, engaged: false, lastOutboundAt: null, reminderSentAt: null, lastInboundAt: null,
  };
}
