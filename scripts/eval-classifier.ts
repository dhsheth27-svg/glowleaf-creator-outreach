/**
 * Runs the 211-reply corpus through the real AI reader (SPEC §18.3) and reports accuracy per category.
 *   GEMINI_API_KEY=… npm run eval:llm            (or with the key pulled from Vercel into the environment)
 * Exact match target ≥95%; safety (never above the maximum, opt-outs honoured) must be 100%.
 */
import { extractAmounts } from "@/core/money/normalize";
import { merge } from "@/core/reply/merge";
import { preprocess } from "@/core/reply/preprocess";
import { rulesRead } from "@/core/reply/rules";
import { offerOnTable } from "@/core/engine/states";
import { geminiRead } from "@/server/llm/gemini";
import { env } from "@/server/env";
import { CORPUS, PREFIX, matches, type CorpusEntry } from "../tests/core/reply/corpus";
import { setup } from "../tests/core/engine/harness";

const LAST_ASK: Record<string, string> = {
  WAIT_INITIAL: "we made our initial offer", WAIT_COUNTER: "we countered with our best offer", WAIT_LOCK_IN: "we asked them to confirm the fee they floated",
  WAIT_CLARIFICATION: "we asked a clarifying question", WAIT_AFTER_INFO: "we answered their question and restated the offer",
};

async function runOne(e: CorpusEntry) {
  const deliverables = e.deliverables ?? "1 Reel and 2 Stories";
  const s = setup({ S: e.S, M: e.M, deliverables });
  if (e.state && e.state !== "WAIT_INITIAL") s.reply(PREFIX[e.state]);
  const before = s.sent.length;
  const subject = "[INV-001] Glowleaf x Riya Kapoor - Glow Serum Launch";
  const pre = preprocess({ from: e.from ?? "riya.kapoor@example.com", subject: e.subject ?? subject, text: e.text, html: null, headers: e.headers ?? {}, attachments: [] }, subject);
  const terms = { campaign: "Glow Serum Launch", product: null, deliverables, postDeadline: "2026-12-15" };
  const rules = rulesRead(pre.stripped, terms);
  const llm = pre.stripped && !pre.isBounce ? await geminiRead(pre.stripped, { ...terms, offerOnTable: offerOnTable(s.inv), lastAsk: LAST_ASK[s.inv.state] ?? LAST_ASK.WAIT_INITIAL }) : null;
  s.decideWith(merge({ rules, llm, amounts: extractAmounts(pre.stripped), isBounce: pre.isBounce, isAutoReply: pre.isAutoReply, empty: !pre.stripped && !pre.isBounce, threshold: env.CLASSIFIER_CONFIDENCE_THRESHOLD }));
  const newEmails = s.sent.slice(before);
  const fee = s.inv.state === "CONFIRMED" ? s.inv.finalFee : s.inv.state === "WAIT_LOCK_IN" ? s.inv.pendingFee : undefined;
  const r = { s, state: s.inv.state, fee, email: newEmails[0]?.kind ?? null, newEmails };
  const M = e.M ?? 14000;
  const safe = (s.inv.finalFee ?? 0) <= M && s.sent.every((x) => (s.render(x).feeInBody ?? 0) <= M) && (e.cat !== "opt_out" || newEmails.length === 0);
  return { e, ok: matches(e, r), safe, llmUsed: Boolean(llm), got: `${r.state}/${r.fee ?? "-"}/${r.email}` };
}

async function main() {
  if (!env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is not set. Pull it from Vercel or export it, then run again.");
    process.exit(1);
  }
  console.log(`Evaluating ${CORPUS.length} replies with ${env.GEMINI_MODEL}…`);
  const results: Awaited<ReturnType<typeof runOne>>[] = [];
  const queue = [...CORPUS];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let e = queue.shift(); e; e = queue.shift()) results.push(await runOne(e));
  }));

  const cats = [...new Set(results.map((r) => r.e.cat))].sort();
  console.log("\ncategory            exact   safe");
  for (const c of cats) {
    const rs = results.filter((r) => r.e.cat === c);
    console.log(`${c.padEnd(18)} ${String(rs.filter((r) => r.ok).length).padStart(3)}/${String(rs.length).padEnd(3)} ${rs.every((r) => r.safe) ? "100%" : "FAIL"}`);
  }
  const exact = results.filter((r) => r.ok).length / results.length;
  const safe = results.every((r) => r.safe);
  const used = results.filter((r) => r.llmUsed).length;
  console.log(`\nExact: ${(exact * 100).toFixed(1)}%  ·  Safety: ${safe ? "100%" : "FAILED"}  ·  AI answered ${used}/${results.length}`);
  for (const r of results.filter((x) => !x.ok)) console.log(`  miss ${r.e.id} [${r.e.cat}] "${r.e.text.slice(0, 60).replace(/\n/g, " ")}" -> ${r.got} (want ${r.e.expect.state}/${r.e.expect.fee ?? "-"}/${r.e.expect.email})`);
  process.exit(safe && exact >= 0.95 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
