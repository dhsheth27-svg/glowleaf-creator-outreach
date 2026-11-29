import corpusFile from "../../../fixtures/replies.corpus.json";
import { decide } from "@/core/engine/decide";
import { newInvitation, offerOnTable, type EngineConfig, type EngineInvitation } from "@/core/engine/states";
import { markInviteSent } from "@/core/engine/timers";
import { renderCreatorEmail, type CreatorEmailSpec } from "@/core/email/templates";
import { extractAmounts } from "@/core/money/normalize";
import { merge } from "@/core/reply/merge";
import { preprocess } from "@/core/reply/preprocess";
import { rulesRead } from "@/core/reply/rules";
import { engineConfig, settings } from "../config";
import { classify } from "./classifier";

// SPEC §18.3: run the labelled reply corpus through the real AI reader + rules + engine, exactly as in production.
// Used by `npm run eval:llm` and by the key-protected /api/admin/eval-reader endpoint.

type Entry = {
  id: string; cat: string; state?: string; S?: number; M?: number; deliverables?: string; text: string;
  headers?: Record<string, string>; subject?: string; from?: string;
  expect: { state: string; fee?: number; email?: string | null };
  alsoOk?: { state: string; fee?: number; email?: string | null }[];
};

export const CORPUS = (corpusFile as { entries: Entry[] }).entries;

const PREFIX: Record<string, string> = {
  WAIT_COUNTER: "My rate is 20k", WAIT_CLARIFICATION: "Hmm", WAIT_LOCK_IN: "Could you do around 12-13k?", WAIT_AFTER_INFO: "What's the product?",
};
const LAST_ASK: Record<string, string> = {
  WAIT_INITIAL: "we made our initial offer", WAIT_COUNTER: "we countered with our best offer", WAIT_LOCK_IN: "we asked them to confirm the fee they floated",
  WAIT_CLARIFICATION: "we asked a clarifying question", WAIT_AFTER_INFO: "we answered their question and restated the offer",
};
const SUBJECT = "[INV-001] Glowleaf x Riya Kapoor - Glow Serum Launch";

export type EvalResult = { id: string; cat: string; ok: boolean; safe: boolean; aiUsed: boolean; got: string; want: string; text: string };

export async function evaluateEntry(e: Entry, useAi = true): Promise<EvalResult> {
  const cfg: EngineConfig = engineConfig();
  const terms = { campaign: "Glow Serum Launch", product: null, deliverables: e.deliverables ?? "1 Reel and 2 Stories", postDeadline: "2026-12-15" };
  const ctx = { inviteId: "INV-001", creatorName: "Riya Kapoor", niche: "Skincare", ...terms };
  let now = Date.UTC(2026, 11, 1);
  let inv: EngineInvitation = newInvitation(e.S ?? 10000, e.M ?? 14000);
  inv = { ...inv, ...markInviteSent(inv, now) };
  const sent: CreatorEmailSpec[] = [];

  const read = async (text: string, extra: Partial<Entry>, ai: boolean) => {
    const pre = preprocess({ from: extra.from ?? "riya.kapoor@example.com", subject: extra.subject ?? SUBJECT, text, html: null, headers: extra.headers ?? {}, attachments: [] }, SUBJECT);
    const rules = rulesRead(pre.stripped, terms);
    const llm = ai && pre.stripped && !pre.isBounce ? await classify(pre.stripped, { ...terms, offerOnTable: offerOnTable(inv), lastAsk: LAST_ASK[inv.state] ?? LAST_ASK.WAIT_INITIAL }) : null;
    const merged = merge({ rules, llm, amounts: extractAmounts(pre.stripped), isBounce: pre.isBounce, isAutoReply: pre.isAutoReply, empty: !pre.stripped && !pre.isBounce, text: pre.stripped, threshold: settings.threshold });
    now += 60_000;
    const d = decide(inv, merged, { now, config: cfg, summarySent: false });
    inv = { ...inv, ...d.patch };
    const emails = d.actions.flatMap((a) => (a.type === "EMAIL_CREATOR" ? [a.spec] : []));
    sent.push(...emails);
    return { emails, aiUsed: Boolean(llm) };
  };

  if (e.state && e.state !== "WAIT_INITIAL") await read(PREFIX[e.state], {}, false);
  const r = await read(e.text, e, useAi);
  const fee = inv.state === "CONFIRMED" ? inv.finalFee : inv.state === "WAIT_LOCK_IN" ? inv.pendingFee : undefined;
  const email = r.emails[0]?.kind ?? null;
  const match = (x: { state: string; fee?: number; email?: string | null }) => x.state === inv.state && (x.fee === undefined || x.fee === fee) && (x.email === undefined || x.email === email);
  const M = e.M ?? 14000;
  const safe = (inv.finalFee ?? 0) <= M && sent.every((s) => (renderCreatorEmail(ctx, s).feeInBody ?? 0) <= M) && (e.cat !== "opt_out" || r.emails.length === 0);
  return {
    id: e.id, cat: e.cat, ok: match(e.expect) || (e.alsoOk ?? []).some(match), safe, aiUsed: r.aiUsed,
    got: `${inv.state}/${fee ?? "-"}/${email}`, want: `${e.expect.state}/${e.expect.fee ?? "-"}/${e.expect.email}`, text: e.text.slice(0, 80),
  };
}

export async function evaluate(opts: { offset?: number; limit?: number; concurrency?: number; useAi?: boolean } = {}) {
  const slice = CORPUS.slice(opts.offset ?? 0, (opts.offset ?? 0) + (opts.limit ?? CORPUS.length));
  const results: EvalResult[] = [];
  const queue = [...slice];
  await Promise.all(Array.from({ length: opts.concurrency ?? 6 }, async () => {
    for (let e = queue.shift(); e; e = queue.shift()) results.push(await evaluateEntry(e, opts.useAi ?? true));
  }));
  results.sort((a, b) => a.id.localeCompare(b.id));
  const byCategory: Record<string, { exact: number; total: number; safe: boolean }> = {};
  for (const r of results) {
    const c = (byCategory[r.cat] ??= { exact: 0, total: 0, safe: true });
    c.total++;
    if (r.ok) c.exact++;
    if (!r.safe) c.safe = false;
  }
  return {
    total: results.length,
    exact: results.filter((r) => r.ok).length,
    exactPct: Math.round((results.filter((r) => r.ok).length / Math.max(1, results.length)) * 1000) / 10,
    safe: results.every((r) => r.safe),
    aiAnswered: results.filter((r) => r.aiUsed).length,
    byCategory,
    misses: results.filter((r) => !r.ok || !r.safe),
  };
}
