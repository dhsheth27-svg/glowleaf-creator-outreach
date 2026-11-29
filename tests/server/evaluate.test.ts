import { describe, expect, it } from "vitest";
import { evaluate } from "@/server/llm/evaluate";

describe("corpus evaluation (rules only, no AI)", () => {
  it("matches the rules-only corpus result: exact and safe", async () => {
    const r = await evaluate({ useAi: false, concurrency: 4 });
    expect(r.total).toBeGreaterThanOrEqual(150);
    expect(r.safe).toBe(true);
    expect(r.exactPct).toBeGreaterThanOrEqual(95);
  });
});
