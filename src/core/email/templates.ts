import type { Issue } from "../workbook/errors";
import type { OutOfScopeType, QuestionTopic } from "../reply/types";
import { firstName, formatDate, formatINR, humanList, textToHtml } from "./format";
import { creatorSubject, escalationSubject, SUMMARY_SUBJECT, validationSubject } from "./subjects";

// SPEC §11.6. Filled only from roster data and code-computed numbers — never from LLM output.
// Our templates never use the words "unsubscribe", "opt out" or "stop" (quoted footers would read as opt-outs).

export type ClarifyVariant = "default" | "scale" | "per_item" | "currency" | "gst";
export type ReminderStage = "initial" | "lock_in" | "counter" | "clarification" | "after_info";

export type CreatorEmailSpec =
  | { kind: "INVITE"; fee: number }
  | { kind: "REMINDER"; stage: ReminderStage; fee: number }
  | { kind: "CLARIFY"; variant: ClarifyVariant; fee: number; amount?: number }
  | { kind: "LOCK_IN_REQUEST"; fee: number }
  | { kind: "COUNTER"; fee: number }
  | { kind: "CONFIRM"; fee: number; acknowledgeQuestions: boolean }
  | { kind: "DECLINE_OVER_MAX"; fee: number }
  | { kind: "DECLINE_THANKS" }
  | { kind: "UNCLEAR_CLOSE" }
  | { kind: "ESCALATION_HOLD"; items: OutOfScopeType[] }
  | { kind: "INFO_ANSWER"; fee: number; topics: QuestionTopic[] }
  | { kind: "CHANNEL_NOTE"; fee: number }
  /** The manager's decision on an escalated request. States no fee and makes no new commitment. */
  | { kind: "ESCALATION_DECISION"; approved: boolean; items: OutOfScopeType[] };

export type CreatorEmailKind = CreatorEmailSpec["kind"];
export type EmailKind = CreatorEmailKind | "ESCALATION_MANAGER" | "SUMMARY" | "VALIDATION_ERROR";

export type InvitationContext = {
  inviteId: string;
  creatorName: string;
  niche: string;
  campaign: string;
  product: string | null;
  deliverables: string;
  postDeadline: string;
};

export type RenderedEmail = { subject: string; text: string; html: string; feeInBody: number | null };

export const ITEM_LABEL: Record<OutOfScopeType | "CHANNEL", string> = {
  EXCLUSIVITY: "exclusivity",
  AD_USAGE: "using your content in ads",
  CONTENT_REUSE: "reusing your content beyond your own posts",
  TERMS_CHANGE: "changes to the deliverables or timeline",
  PAYMENT_TERMS: "payment terms",
  BARTER: "working without a fee",
  EXTRA_COSTS: "additional costs",
  OTHER: "your additional request",
  CHANNEL: "being contacted outside email",
};

const SIGN_OFF = "Warm regards,\nTeam Glowleaf";
const HOW_TO_REPLY = "If this works for you, just reply \"Yes\" and we'll lock it in. If you have a different fee in mind, reply with the amount.";

function terms(c: InvitationContext, fee: number) {
  return `What we'd need: ${c.deliverables}\nPosting deadline: ${formatDate(c.postDeadline)}\nFee: ${formatINR(fee)}`;
}
const campaignPhrase = (c: InvitationContext) => `our ${c.campaign} campaign${c.product ? ` for ${c.product}` : ""}`;

function answer(topic: QuestionTopic, c: InvitationContext, fee: number): string {
  switch (topic) {
    case "PRODUCT":
      return c.product
        ? `The product is ${c.product}, for ${campaignPhrase(c)}. Our team will share full product details once we've confirmed.`
        : `This is for our ${c.campaign} campaign. Our team will share full product details once we've confirmed.`;
    case "CAMPAIGN":
      return `This is ${campaignPhrase(c)}, from Glowleaf, a skincare brand based in Mumbai.`;
    case "DELIVERABLES":
      return `What we'd need is: ${c.deliverables}.`;
    case "DEADLINE":
      return `The posting deadline is ${formatDate(c.postDeadline)}.`;
    case "FEE":
      return `The fee we're offering is ${formatINR(fee)}. If you had a different figure in mind, just reply with it.`;
    case "LOGISTICS":
      return "Our team will share those details as soon as we've confirmed.";
    default:
      return "Our team will share more details as soon as we've confirmed.";
  }
}

function clarifyText(variant: ClarifyVariant, c: InvitationContext, fee: number, amount?: number): string {
  const by = formatDate(c.postDeadline);
  switch (variant) {
    case "scale":
      return `Thanks for getting back to us! Just to confirm, did you mean ${formatINR(amount ?? 0)} in total for ${c.deliverables}, posting by ${by}? A simple Yes works.`;
    case "per_item":
      return `Thanks for getting back to us! Just to confirm, is ${formatINR(amount ?? 0)} your total fee for all of ${c.deliverables}, posting by ${by}? A simple Yes works, or tell us your total fee.`;
    case "currency":
      return `Thanks for getting back to us! Could you share your fee in Indian rupees? For reference, our offer is ${formatINR(fee)} for ${c.deliverables}, posting by ${by}. Reply Yes if that works.`;
    case "gst":
      return `Thanks for getting back to us! Is ${formatINR(amount ?? 0)} + GST your total, or would ${formatINR(amount ?? 0)} inclusive of GST work for ${c.deliverables}, posting by ${by}? Reply Yes if ${formatINR(amount ?? 0)} inclusive works, or tell us the total amount.`;
    default:
      return `Thanks for getting back to us! Just to make sure we've understood correctly, are you happy to go ahead at ${formatINR(fee)} for ${c.deliverables}, posting by ${by}? A simple Yes or No works, or tell us the fee you have in mind.`;
  }
}

/** The figure an email states, for the dispatch guard (SPEC §11.5). */
function statedFee(spec: CreatorEmailSpec): number | null {
  switch (spec.kind) {
    case "DECLINE_THANKS":
    case "UNCLEAR_CLOSE":
    case "ESCALATION_HOLD":
    case "ESCALATION_DECISION":
      return null;
    case "CLARIFY":
      return Math.max(spec.fee, spec.amount ?? 0);
    default:
      return spec.fee;
  }
}

export function renderCreatorEmail(c: InvitationContext, spec: CreatorEmailSpec): RenderedEmail {
  const hi = `Hi ${firstName(c.creatorName)},`;
  const by = formatDate(c.postDeadline);
  let body: string;
  switch (spec.kind) {
    case "INVITE":
      body = `${hi}\n\nI'm writing from Glowleaf, a skincare brand based in Mumbai. We'd love to collaborate with you on ${campaignPhrase(c)}.${c.niche ? ` Your ${c.niche.toLowerCase()} content feels like a great fit.` : ""}\n\n${terms(c, spec.fee)}\n\n${HOW_TO_REPLY}`;
      break;
    case "REMINDER": {
      const lead =
        spec.stage === "initial"
          ? `Just following up on our note about ${campaignPhrase(c)}. Here are the details again:\n\n${terms(c, spec.fee)}\n\n${HOW_TO_REPLY}`
          : spec.stage === "lock_in"
            ? `Just checking in. We can do ${formatINR(spec.fee)} for ${c.deliverables}, posting by ${by}. Shall we lock it in? Just reply Yes to confirm.`
            : spec.stage === "counter"
              ? `Just checking in on our offer of ${formatINR(spec.fee)} for ${c.deliverables}, posting by ${by}. If that works for you, reply Yes and we'll confirm right away.`
              : spec.stage === "clarification"
                ? `Just checking in. ${clarifyText("default", c, spec.fee).replace("Thanks for getting back to us! ", "")}`
                : `Just checking in on our offer: ${c.deliverables}, posting by ${by}, for ${formatINR(spec.fee)}. Reply Yes to confirm, or tell us the fee you have in mind.`;
      body = `${hi}\n\n${lead}`;
      break;
    }
    case "CLARIFY":
      body = `${hi}\n\n${clarifyText(spec.variant, c, spec.fee, spec.amount)}`;
      break;
    case "LOCK_IN_REQUEST":
      body = `${hi}\n\nThanks for getting back to us! We can do ${formatINR(spec.fee)} for ${c.deliverables}, posting by ${by}. Shall we lock it in? Just reply Yes to confirm.`;
      break;
    case "COUNTER":
      body = `${hi}\n\nThank you for sharing your rate. The best we're able to offer for this campaign is ${formatINR(spec.fee)} for ${c.deliverables}, posting by ${by}. If that works for you, reply Yes and we'll confirm right away.`;
      break;
    case "CONFIRM":
      body = `${hi}\n\nWonderful, you're confirmed!\n\nFee: ${formatINR(spec.fee)}\nDeliverables: ${c.deliverables}\nPosting deadline: ${by}\n\nOur team will be in touch shortly with the product and brief details.${spec.acknowledgeQuestions ? " We'll answer your questions then too." : ""}`;
      break;
    case "DECLINE_OVER_MAX":
      body = `${hi}\n\nThank you for considering this. We're not able to go beyond ${formatINR(spec.fee)} for this campaign, so we won't be able to take it forward this time. We'd love to work together on a future campaign.`;
      break;
    case "DECLINE_THANKS":
      body = `${hi}\n\nThanks for letting us know. Hope we can work together another time.`;
      break;
    case "UNCLEAR_CLOSE":
      body = `${hi}\n\nSince we haven't been able to confirm the details, we'll close this invitation for now. Thank you for your time.`;
      break;
    case "ESCALATION_HOLD":
      body = `${hi}\n\nThanks for your message. I've passed your request about ${humanList(spec.items.map((i) => ITEM_LABEL[i]))} to the Glowleaf brand team, who will get back to you directly.`;
      break;
    case "INFO_ANSWER": {
      const topics = [...new Set(spec.topics.length ? spec.topics : (["OTHER"] as QuestionTopic[]))];
      const answers = topics.map((t) => answer(t, c, spec.fee)).join("\n\n");
      body = `${hi}\n\nThanks for your question!\n\n${answers}\n\nTo recap: ${c.deliverables}, posting by ${by}, for ${formatINR(spec.fee)}. Reply Yes to confirm, or tell us the fee you have in mind.`;
      break;
    }
    case "CHANNEL_NOTE":
      body = `${hi}\n\nThanks! We're only able to coordinate collaborations over email, so let's continue here.\n\nOur offer: ${c.deliverables}, posting by ${by}, for ${formatINR(spec.fee)}. Reply Yes to confirm, or tell us the fee you have in mind.`;
      break;
    case "ESCALATION_DECISION": {
      const what = humanList(spec.items.map((i) => ITEM_LABEL[i]));
      body = spec.approved
        ? `${hi}\n\nGood news: the Glowleaf brand team is happy with your request about ${what}. Someone from the team will be in touch shortly to finalise the details for ${campaignPhrase(c)}.`
        : `${hi}\n\nThanks for your patience. The Glowleaf brand team isn't able to agree to ${what} for this campaign. We'd still love to work with you, and someone from the team will be in touch about the original terms.`;
      break;
    }
  }
  const text = `${body}\n\n${SIGN_OFF}`;
  return { subject: creatorSubject(c.inviteId, c.creatorName, c.campaign), text, html: textToHtml(text), feeInBody: statedFee(spec) };
}

// ---------------- Manager emails ----------------

export type EscalationFacts = {
  inviteId: string;
  creatorName: string;
  creatorEmail: string;
  campaign: string;
  product: string | null;
  deliverables: string;
  postDeadline: string;
  standardFee: number;
  maxFee: number;
  items: (OutOfScopeType | "CHANNEL")[];
  quotes: string[];
  creatorWords: string;
  negotiation: string;
  creatorWasNotified: boolean;
  /** Link to the live run page, where the manager can decide in one click. */
  dashboardUrl?: string | null;
};

export function renderEscalation(f: EscalationFacts): RenderedEmail {
  const items = f.items.map((i) => ITEM_LABEL[i]);
  const headline =
    f.items[0] === "CHANNEL"
      ? `${f.creatorName} has asked not to be contacted by email and to use another channel instead. This needs your decision.`
      : `${f.creatorName} has asked about ${humanList(items)}, which the invitation doesn't cover. This needs your decision.`;
  const words = f.creatorWords.length > 1200 ? f.creatorWords.slice(0, 1199) + "…" : f.creatorWords;
  const text = [
    headline,
    "",
    `Creator: ${f.creatorName} <${f.creatorEmail}>`,
    `Invitation: ${f.inviteId}`,
    `Campaign: ${f.campaign}`,
    ...(f.product ? [`Product: ${f.product}`] : []),
    `Deliverables: ${f.deliverables}`,
    `Posting deadline: ${formatDate(f.postDeadline)}`,
    `Standard fee: ${formatINR(f.standardFee)}`,
    `Approved maximum: ${formatINR(f.maxFee)}`,
    `Fee status: ${f.negotiation}`,
    "",
    "What was requested:",
    ...f.items.map((i, k) => `- ${ITEM_LABEL[i]}${f.quotes[k] ? `: "${f.quotes[k].replace(/\s+/g, " ").slice(0, 200)}"` : ""}`),
    "",
    "The creator's own words:",
    words || "(no text)",
    "",
    f.creatorWasNotified
      ? `The creator has been told the request is with the brand team. Nothing has been agreed or refused. Reply to the creator directly at ${f.creatorEmail}, quoting [${f.inviteId}].`
      : `The creator asked not to receive email, so we have not replied. Nothing has been agreed or refused. Please reach out through the channel they asked for, quoting [${f.inviteId}].`,
    ...(f.dashboardUrl ? ["", `Approve or decline in one click, and see the whole campaign live: ${f.dashboardUrl}`] : []),
    "",
    "Glowleaf Outreach",
  ].join("\n");
  return { subject: escalationSubject(f.inviteId), text, html: textToHtml(text), feeInBody: null };
}

/** SPEC §13.1: text/plain only, body is exactly the lines. */
export const renderSummary = (body: string): RenderedEmail => ({ subject: SUMMARY_SUBJECT, text: body, html: "", feeInBody: null });

export function renderValidationError(filename: string, errors: Issue[], warnings: Issue[]): RenderedEmail {
  const text = [
    "Hello,",
    "",
    `We couldn't start creator outreach from ${filename} because it has ${errors.length} problem(s):`,
    "",
    ...errors.map((e, k) => `${k + 1}. ${e.message}\n   How to fix: ${e.fix}`),
    ...(warnings.length ? ["", "Also worth checking (these don't block the upload):", ...warnings.map((w) => `- ${w.message}`)] : []),
    "",
    "No emails were sent to any creator. Fix the problems above and upload the file again.",
    "",
    "Glowleaf Outreach",
  ].join("\n");
  return { subject: validationSubject(errors.length, filename), text, html: textToHtml(text), feeInBody: null };
}
