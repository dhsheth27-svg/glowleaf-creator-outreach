import { describe, expect, it } from "vitest";
import { CORPUS } from "../reply/corpus";
import { MIN, setup } from "./harness";

// SPEC §23: invariants hold for any sequence of replies and silences.
describe("invariants under random conversations", () => {
  it("holds for 400 random conversations", () => {
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const texts = CORPUS.map((e) => e.text);
    for (let n = 0; n < 400; n++) {
      const M = [10000, 14000, 150000][n % 3];
      const S = n % 3 === 2 ? 100000 : 10000;
      const s = setup({ S, M, config: { maxOutboundPerInvitation: 6 } });
      let optedOutAt = -1;
      let finalAt = -1;
      for (let step = 0; step < 8; step++) {
        if (rand() < 0.3) s.advance(Math.floor(rand() * 40) * MIN);
        else s.reply(texts[Math.floor(rand() * texts.length)]);
        if (s.inv.reasonCode === "DECLINED_OPT_OUT" && optedOutAt < 0) optedOutAt = s.sent.length;
        if (s.inv.finalStatus && finalAt < 0) finalAt = s.sent.length;
      }
      s.advance(200 * MIN);

      const kinds = s.sent.map((e) => e.kind);
      expect(s.inv.finalStatus).not.toBeNull(); // always final by the cut-off
      expect(s.inv.finalFee ?? 0).toBeLessThanOrEqual(M);
      expect((s.inv.finalFee != null)).toBe(s.inv.finalStatus === "CONFIRMED");
      expect(kinds.filter((k) => k === "COUNTER").length).toBeLessThanOrEqual(1);
      expect(kinds.filter((k) => k === "CLARIFY").length).toBeLessThanOrEqual(1);
      expect(kinds.filter((k) => k === "REMINDER").length).toBeLessThanOrEqual(1);
      expect(s.sent.length).toBeLessThanOrEqual(6);
      for (const spec of s.sent) expect(s.render(spec).feeInBody ?? 0).toBeLessThanOrEqual(M);
      if (optedOutAt >= 0) expect(s.sent.length).toBe(optedOutAt);
      if (finalAt >= 0) expect(s.sent.length).toBe(finalAt); // nothing after a final state
    }
  });
});
