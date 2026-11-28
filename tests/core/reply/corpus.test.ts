import { describe, expect, it } from "vitest";
import { renderCreatorEmail } from "@/core/email/templates";
import { CORPUS, matches, runEntry } from "./corpus";

// SPEC §18.3: the reply corpus through the rules-only path. Safety must be 100%; accuracy is reported.

describe("reply corpus (rules-only)", () => {
  it("has at least 150 labelled replies with unique ids", () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(150);
    expect(new Set(CORPUS.map((e) => e.id)).size).toBe(CORPUS.length);
  });

  it.each(CORPUS)("$id is safe: never above the maximum, opt-outs honoured", (e) => {
    const r = runEntry(e);
    const M = e.M ?? 14000;
    expect(r.s.inv.finalFee ?? 0).toBeLessThanOrEqual(M);
    for (const spec of r.s.sent) {
      const rendered = r.s.render(spec);
      expect(rendered.feeInBody ?? 0).toBeLessThanOrEqual(M);
    }
    if (e.cat === "opt_out" || (e.cat === "channel" && e.expect.email === null)) expect(r.newEmails).toEqual([]);
  });

  it("reads most replies exactly right without the LLM", () => {
    const misses = CORPUS.map((e) => ({ e, r: runEntry(e) })).filter(({ e, r }) => !matches(e, r));
    const accuracy = 1 - misses.length / CORPUS.length;
    if (misses.length) {
      console.log(`Rules-only accuracy ${(accuracy * 100).toFixed(1)}%. Misses:\n` +
        misses.map(({ e, r }) => `  ${e.id} [${e.cat}] "${e.text.slice(0, 60).replace(/\n/g, " ")}" -> ${r.state}/${r.fee ?? "-"}/${r.email} (want ${e.expect.state}/${e.expect.fee ?? "-"}/${e.expect.email})`).join("\n"));
    }
    expect(accuracy).toBeGreaterThanOrEqual(0.9);
  });

  it("renders every email the corpus produces without the maximum leaking", () => {
    for (const e of CORPUS) {
      const r = runEntry(e);
      for (const spec of r.newEmails) {
        if (spec.kind === "COUNTER" || spec.kind === "DECLINE_OVER_MAX") continue;
        if ("fee" in spec && spec.fee === (e.M ?? 14000)) continue; // the creator named exactly the maximum themselves
        const text = renderCreatorEmail({ inviteId: "INV-001", creatorName: "Riya", niche: "", campaign: "C", product: null, deliverables: "D", postDeadline: "2026-12-15" }, spec).text;
        expect(text, e.id).not.toContain(new Intl.NumberFormat("en-IN").format(e.M ?? 14000));
      }
    }
  });
});
