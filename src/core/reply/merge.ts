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
  /** The creator's stripped text; used for checks that must not depend on the AI. */
  text: string;
}): ReplyInterpretation {
  const { rules, llm, amounts, threshold } = args;
  const base = llm ?? rules;

  // Opt-outs err on the side of honouring — except when the AI is confident the creator said yes or named a fee and
  // did not opt out ("Yes 10k! Don't message me before Monday"): a false opt-out silently ends the deal.
  const aiSaysDeal = Boolean(llm && llm.confidence >= threshold && !llm.optOut && (llm.accept || llm.fee));
  const optOut = (rules.optOut && !aiSaysDeal) || Boolean(llm && llm.optOut && llm.confidence >= 0.5);

  // Fee cross-check: the LLM's amount must be one the money reader found in the text.
  let fee = base.fee;
  if (llm?.fee && llm.fee.amount != null) {
    const seen = amounts.some((a) => a.amount === llm.fee!.amount || a.rangeMin === llm.fee!.amount || a.rangeMax === llm.fee!.amount);
    if (!seen) {
      const explicit = amounts.filter((a) => a.explicit || a.amount >= 1000);
      fee = explicit.length === 1 && rules.fee ? rules.fee : null;
    }
  }
  // Where the rules read the same figure, their precise wording checks win: a question mark makes it tentative
  // ("How about 11,500?"), "+ GST" must be written to count, and per-item / foreign currency is never dropped.
  if (llm && fee && fee === llm.fee && rules.fee && rules.fee.amount === fee.amount) {
    fee = {
      ...fee,
      firm: fee.firm && rules.fee.firm,
      plusGst: rules.fee.plusGst,
      basis: fee.basis === "per_item" || rules.fee.basis === "per_item" ? "per_item" : fee.basis,
      currency: fee.currency === "OTHER" || rules.fee.currency === "OTHER" ? "OTHER" : fee.currency,
    };
  } else if (llm && !llm.fee && rules.fee && (rules.fee.basis === "per_item" || rules.fee.currency === "OTHER" || rules.fee.plusGst)) {
    // The LLM missed a fee the rules see as needing a clarification; keep the safer reading.
    fee = rules.fee;
  }

  const outOfScope = new Map<string, { type: ReplyInterpretation["outOfScope"][number]["type"]; quote: string }>();
  // "12k + GST" is a fee question handled by GST_POLICY, not a payment-terms escalation — unless the rules saw real payment terms.
  const gstOnly = Boolean(rules.fee?.plusGst) && !rules.outOfScope.some((o) => o.type === "PAYMENT_TERMS");
  for (const o of [...(llm?.outOfScope ?? []), ...rules.outOfScope]) {
    if (gstOnly && o.type === "PAYMENT_TERMS" && /gst/i.test(o.quote)) continue;
    if (!o.coveredByInvitation && !outOfScope.has(o.type)) outOfScope.set(o.type, { type: o.type, quote: o.quote });
  }

  const confident = base.confidence >= threshold;
  // An emoji or punctuation alone ("👍") is never a clear yes (SPEC §9.4 P10): ask once instead.
  const wordless = !/[\p{L}\p{N}]/u.test(args.text);
  return {
    isBounce: args.isBounce,
    isAutoReply: args.isAutoReply || Boolean(llm?.isAutoReply) || rules.isAutoReply,
    optOut,
    alternateChannelOnly: base.alternateChannelOnly || rules.alternateChannelOnly,
    decline: confident ? base.decline : false,
    // A plain, unhedged yes the rules are sure about still counts when the AI was unsure or absent (e.g. "yesss count me
    // innnn") — never over a confident AI reading that it is not a yes.
    // Never when a fee is named: "yes 12k" must not become a yes to the standard fee.
    accept: !wordless && ((confident && base.accept) || (rules.accept && rules.confidence >= 0.9 && !rules.fee && !base.decline && !optOut && (!llm || !confident))),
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
