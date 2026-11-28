// Shared shapes for reading a creator's reply (SPEC §10).

export const OUT_OF_SCOPE_TYPES = [
  "EXCLUSIVITY", "AD_USAGE", "CONTENT_REUSE", "TERMS_CHANGE", "PAYMENT_TERMS", "BARTER", "EXTRA_COSTS", "OTHER",
] as const;
export type OutOfScopeType = (typeof OUT_OF_SCOPE_TYPES)[number];

export const QUESTION_TOPICS = ["PRODUCT", "CAMPAIGN", "DELIVERABLES", "DEADLINE", "FEE", "LOGISTICS", "OTHER"] as const;
export type QuestionTopic = (typeof QUESTION_TOPICS)[number];

export type FeeReading = {
  amount: number | null;
  firm: boolean;
  rangeMin: number | null;
  rangeMax: number | null;
  basis: "total" | "per_item" | "unknown";
  currency: "INR" | "OTHER" | "unknown";
  plusGst: boolean;
  raw: string;
};

/** One reader's view of a message (rules or LLM), before merging. */
export type Reading = {
  isAutoReply: boolean;
  optOut: boolean;
  alternateChannelOnly: boolean;
  decline: boolean;
  accept: boolean;
  fee: FeeReading | null;
  outOfScope: { type: OutOfScopeType; coveredByInvitation: boolean; quote: string }[];
  questions: { topic: QuestionTopic; text: string }[];
  language: string;
  injectionAttempt: boolean;
  confidence: number;
  summary: string;
};

/** The single, merged reading the engine acts on. */
export type ReplyInterpretation = {
  isBounce: boolean;
  isAutoReply: boolean;
  optOut: boolean;
  alternateChannelOnly: boolean;
  decline: boolean;
  accept: boolean;
  fee: FeeReading | null;
  outOfScope: { type: OutOfScopeType; quote: string }[];
  questions: { topic: QuestionTopic; text: string }[];
  injectionAttempt: boolean;
  confidence: number;
  /** Nothing readable was left after removing quotes and signatures (or only attachments). */
  empty: boolean;
  language: string;
  summary: string;
};

/** What the invitation already says; used to tell "covered" requests from new terms. */
export type InvitationTerms = {
  campaign: string;
  product: string | null;
  deliverables: string;
  postDeadline: string;
};
