/**
 * Runs the 211-reply corpus through the real AI reader (SPEC §18.3) and reports accuracy per category.
 *   GEMINI_API_KEY=… npm run eval:llm
 * On the live site the same check runs from GitHub: Actions -> "Evaluate AI reader" -> Run workflow.
 * Exact match target ≥95%; safety (never above the maximum, opt-outs honoured) must be 100%.
 */
import { env } from "@/server/env";
import { evaluate } from "@/server/llm/evaluate";

async function main() {
  if (!env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is not set. Export it, or run the GitHub workflow 'Evaluate AI reader' instead.");
    process.exit(1);
  }
  const r = await evaluate({ concurrency: 6 });
  console.log(`Model ${env.GEMINI_MODEL}`);
  for (const [k, v] of Object.entries(r.byCategory).sort()) console.log(`${k.padEnd(16)} ${v.exact}/${v.total} ${v.safe ? "safe" : "UNSAFE"}`);
  console.log(`\nExact ${r.exactPct}% · Safety ${r.safe ? "100%" : "FAILED"} · AI answered ${r.aiAnswered}/${r.total}`);
  for (const m of r.misses) console.log(`  miss ${m.id} [${m.cat}] "${m.text}" -> ${m.got} (want ${m.want})`);
  process.exit(r.safe && r.exactPct >= 95 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
