import type { Amount } from "../money/normalize";
import type { Reading, ReplyInterpretation } from "./types";

// SPEC §10.6: combine the rules reading and the LLM reading into one interpretation.
// The LLM may only point at numbers that really appear in the creator's own text.

export function merge(args: {
  rules: Reading;
  llm: Reading | null;
  amounts: Amount[];
  isBounce: boolean;
  isAutoReply: boolean;
  empty: boolean;
  threshold: number;
}): ReplyInterpretation {
  const { rules, llm, amounts, threshold } = args;
  const base = llm ?? rules;

  const optOut = rules.optOut || Boolean(llm && llm.optOut && llm.confidence >= 0.5);

  // Fee cross-check: the LLM's amount must be one the money reader found in the text.
  let fee = base.fee;
  if (llm?.fee && llm.fee.amount != null) {
    const seen = amounts.some((a) => a.amount === llm.fee!.amount || a.rangeMin === llm.fee!.amount || a.rangeMax === llm.fee!.amount);
    if (!seen) {
      const explicit = amounts.filter((a) => a.explicit || a.amount >= 1000);
      fee = explicit.length === 1 && rules.fee ? rules.fee : null;
    }
  } else if (llm && !llm.fee && rules.fee && (rules.fee.basis === "per_item" || rules.fee.currency === "OTHER" || rules.fee.plusGst)) {
    // The LLM missed a fee the rules see as needing a clarification; keep the safer reading.
    fee = rules.fee;
  }

  const outOfScope = new Map<string, { type: ReplyInterpretation["outOfScope"][number]["type"]; quote: string }>();
  for (const o of [...(llm?.outOfScope ?? []), ...rules.outOfScope]) {
    if (!o.coveredByInvitation && !outOfScope.has(o.type)) outOfScope.set(o.type, { type: o.type, quote: o.quote });
  }

  const confident = base.confidence >= threshold;
  return {
    isBounce: args.isBounce,
    isAutoReply: args.isAutoReply || Boolean(llm?.isAutoReply) || rules.isAutoReply,
    optOut,
    alternateChannelOnly: base.alternateChannelOnly || rules.alternateChannelOnly,
    decline: confident ? base.decline : false,
    // A plain, unhedged yes the rules are sure about still counts when the AI was unsure (e.g. "yesss count me innnn").
    // Never when a fee is named: "yes 12k" must not become a yes to the standard fee.
    accept: (confident && base.accept) || (rules.accept && rules.confidence >= 0.9 && !rules.fee && !base.decline && !optOut),
    fee: confident ? fee : null,
    outOfScope: [...outOfScope.values()],
    questions: (base.questions.length ? base.questions : rules.questions).filter((q) => /\p{L}/u.test(q.text)),
    injectionAttempt: rules.injectionAttempt || Boolean(llm?.injectionAttempt),
    confidence: base.confidence,
    empty: args.empty,
    language: base.language,
    summary: base.summary,
  };
}
