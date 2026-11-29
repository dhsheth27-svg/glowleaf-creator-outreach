// Plain-English lessons from a run, for the manager (pure; no I/O). They answer "what should I change next
// campaign?" — the brief's goal is closing in a day without the manager being the bottleneck.

export type InsightInvitation = {
  inviteId: string;
  niche: string;
  status: "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED" | "IN_PROGRESS";
  reasonCode: string | null;
  standardFee: number;
  maxFee: number;
  finalFee: number | null;
  counterUsed: boolean;
  engaged: boolean;
  escalationItems: string[];
};

export type Insight = { tone: "good" | "watch" | "act"; title: string; detail: string };

const inr = (n: number) => "₹" + new Intl.NumberFormat("en-IN").format(n);
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const ITEM: Record<string, string> = {
  EXCLUSIVITY: "exclusivity", AD_USAGE: "ad usage", CONTENT_REUSE: "content reuse", TERMS_CHANGE: "changing deliverables or dates",
  PAYMENT_TERMS: "payment terms", BARTER: "working for product", EXTRA_COSTS: "extra costs", OTHER: "other terms", CHANNEL: "moving off email",
};

/** "1 accepted our counter at the maximum, 1 declined, 2 still deciding." */
function counterOutcome(countered: InsightInvitation[]): string {
  const accepted = countered.filter((i) => i.status === "CONFIRMED").length;
  const deciding = countered.filter((i) => i.status === "IN_PROGRESS").length;
  const other = countered.length - accepted - deciding;
  const parts = [`${accepted} accepted our counter at the maximum`];
  if (other) parts.push(`${other} didn't`);
  if (deciding) parts.push(`${deciding} still deciding`);
  return parts.join(", ") + ".";
}

export function buildInsights(invs: InsightInvitation[]): Insight[] {
  const out: Insight[] = [];
  if (!invs.length) return out;
  const finished = invs.filter((i) => i.status !== "IN_PROGRESS");
  const confirmed = invs.filter((i) => i.status === "CONFIRMED");

  // The brief's headline problem: deals closing above the approved rate.
  const above = confirmed.filter((i) => (i.finalFee ?? 0) > i.maxFee).length;
  const saved = confirmed.reduce((s, i) => s + (i.maxFee - (i.finalFee ?? 0)), 0);
  out.push(above === 0
    ? { tone: "good", title: "No deal closed above its approved maximum", detail: `${plural(confirmed.length, "deal")} confirmed, all within limits${saved > 0 ? `, ${inr(saved)} below what the maximums allowed` : ""}. By hand, about one deal in four went over.` }
    : { tone: "act", title: `${above} deal(s) above the maximum`, detail: "This should be impossible; check the audit log." });

  // Asks above the maximum: maybe the maximums are below market for some niches.
  const countered = invs.filter((i) => i.counterUsed);
  if (countered.length && countered.length / Math.max(1, finished.length || invs.length) >= 0.3) {
    const byNiche = new Map<string, number>();
    for (const i of countered) byNiche.set(i.niche || "unspecified", (byNiche.get(i.niche || "unspecified") ?? 0) + 1);
    const [topNiche, n] = [...byNiche.entries()].sort((a, b) => b[1] - a[1])[0];
    out.push({
      tone: "watch",
      title: `${countered.length} of ${invs.length} creators asked above their maximum`,
      detail: `${counterOutcome(countered)} ${n > 1 ? `Most were ${topNiche} creators; their maximums may be below market.` : "Consider whether those maximums are realistic."}`,
    });
  } else if (countered.length) {
    out.push({ tone: "good", title: `${plural(countered.length, "creator")} asked above the maximum`, detail: `${counterOutcome(countered)} Only a few did, so the approved ranges look about right.` });
  }

  // Escalation topics: put recurring requests into the brief next time.
  const topics = new Map<string, number>();
  for (const i of invs.filter((x) => x.status === "ESCALATED")) for (const t of i.escalationItems) topics.set(t, (topics.get(t) ?? 0) + 1);
  if (topics.size) {
    const [top, n] = [...topics.entries()].sort((a, b) => b[1] - a[1])[0];
    out.push({
      tone: "act",
      title: `${plural(invs.filter((x) => x.status === "ESCALATED").length, "creator")} need${invs.filter((x) => x.status === "ESCALATED").length === 1 ? "s" : ""} your decision`,
      detail: `Most common request: ${ITEM[top] ?? top.toLowerCase()} (${n}). ${n > 1 && top !== "CHANNEL" ? `Stating your ${ITEM[top] ?? "policy"} terms in the deliverables next time will let these close on their own.` : "Decide on the run page; the creator gets a polite reply."}`,
    });
  }

  // Silence and bad addresses.
  const silent = invs.filter((i) => i.status === "NO_RESPONSE" && i.reasonCode !== "NO_RESPONSE_BOUNCED" && i.reasonCode !== "NO_RESPONSE_SEND_FAILED").length;
  const bounced = invs.filter((i) => i.reasonCode === "NO_RESPONSE_BOUNCED" || i.reasonCode === "NO_RESPONSE_SEND_FAILED").length;
  if (bounced) out.push({ tone: "act", title: `${plural(bounced, "email address")} didn't work`, detail: "Those invitations bounced or couldn't be sent. Correct the addresses in your roster before the next campaign." });
  if (silent && silent / invs.length >= 0.25) out.push({ tone: "watch", title: `${silent} of ${invs.length} creators never replied`, detail: "Each got one reminder. A quick DM to check they use this email may help before the next campaign." });

  // Opt-outs.
  const optOuts = invs.filter((i) => i.reasonCode === "DECLINED_OPT_OUT").length;
  if (optOuts) out.push({ tone: "watch", title: `${plural(optOuts, "creator")} asked not to be emailed`, detail: "They were not contacted again. Remove them from future rosters." });

  // Unclear replies.
  const unclear = invs.filter((i) => i.reasonCode === "DECLINED_UNCLEAR_TWICE").length;
  if (unclear) out.push({ tone: "watch", title: `${plural(unclear, "reply", "replies")} stayed unclear`, detail: "After one clarifying question these were treated as a no, as the brief asks." });

  // Fees: how often the standard fee was enough.
  if (confirmed.length) {
    const atStd = confirmed.filter((i) => i.finalFee === i.standardFee).length;
    const premium = confirmed.reduce((s, i) => s + ((i.finalFee ?? 0) - i.standardFee) / i.standardFee, 0) / confirmed.length;
    out.push({ tone: "good", title: `${atStd} of ${confirmed.length} confirmed at the standard fee`, detail: `On average, deals closed ${premium >= 0 ? `${Math.round(premium * 100)}% above` : `${Math.round(-premium * 100)}% below`} the standard fee.` });
  }

  // Who is still being chased.
  const open = invs.filter((i) => i.status === "IN_PROGRESS");
  if (open.length) out.push({ tone: "watch", title: `${plural(open.length, "creator")} still being chased`, detail: `${open.map((i) => i.inviteId).slice(0, 6).join(", ")}${open.length > 6 ? "…" : ""}. Every one will be closed before the two-hour cut-off.` });
  else out.push({ tone: "good", title: "Everyone is accounted for", detail: "Every invitation reached a final status; nobody is still being chased." });

  return out;
}

/** Best case (everyone at standard), worst case (everyone at max), committed so far, and what's still open. */
export function budgetEnvelope(invs: Pick<InsightInvitation, "status" | "standardFee" | "maxFee" | "finalFee">[]) {
  const sum = (f: (i: (typeof invs)[number]) => number) => invs.reduce((s, i) => s + f(i), 0);
  return {
    bestCase: sum((i) => i.standardFee),
    worstCase: sum((i) => i.maxFee),
    committed: sum((i) => (i.status === "CONFIRMED" ? i.finalFee ?? 0 : 0)),
    stillOpenMax: sum((i) => (i.status === "IN_PROGRESS" ? i.maxFee : 0)),
    savedVsMax: sum((i) => (i.status === "CONFIRMED" ? i.maxFee - (i.finalFee ?? 0) : 0)),
  };
}
