import { describe, expect, it } from "vitest";
import { budgetEnvelope, buildInsights, type InsightInvitation } from "@/core/insights";

const inv = (o: Partial<InsightInvitation>): InsightInvitation => ({
  inviteId: "INV-001", niche: "Skincare", status: "CONFIRMED", reasonCode: "ACCEPTED_STANDARD", standardFee: 10000, maxFee: 14000,
  finalFee: 10000, counterUsed: false, engaged: true, escalationItems: [], ...o,
});

describe("insights", () => {
  it("always states the overpay guarantee first", () => {
    const r = buildInsights([inv({}), inv({ inviteId: "INV-002", finalFee: 12000, reasonCode: "ACCEPTED_ASK_WITHIN_MAX" })]);
    expect(r[0]).toMatchObject({ tone: "good", title: "No deal closed above its approved maximum" });
    expect(r[0].detail).toContain("₹6,000 below");
  });

  it("flags many asks above the maximum, by niche", () => {
    const r = buildInsights([
      inv({ inviteId: "A", niche: "Beauty", counterUsed: true, status: "DECLINED", finalFee: null }),
      inv({ inviteId: "B", niche: "Beauty", counterUsed: true, finalFee: 14000 }),
      inv({ inviteId: "C" }),
    ]);
    const t = r.find((x) => x.title.includes("asked above their maximum"))!;
    expect(t.tone).toBe("watch");
    expect(t.detail).toContain("Beauty");
    expect(t.detail).toContain("1 accepted our counter at the maximum, 1 didn't.");
  });

  it("says who is still deciding on a counter", () => {
    const r = buildInsights([inv({ inviteId: "A", counterUsed: true, status: "IN_PROGRESS", finalFee: null, reasonCode: null }), inv({ inviteId: "B" })]);
    expect(r.find((x) => x.title.includes("asked above"))!.detail).toContain("0 accepted our counter at the maximum, 1 still deciding.");
  });

  it("turns recurring escalation topics into a brief suggestion", () => {
    const r = buildInsights([
      inv({ inviteId: "A", status: "ESCALATED", finalFee: null, escalationItems: ["AD_USAGE"] }),
      inv({ inviteId: "B", status: "ESCALATED", finalFee: null, escalationItems: ["AD_USAGE", "EXCLUSIVITY"] }),
    ]);
    const t = r.find((x) => x.title.includes("need your decision"))!;
    expect(t.detail).toContain("ad usage (2)");
    expect(t.detail).toContain("deliverables next time");
  });

  it("covers bounces, silence, opt-outs, unclear and open invitations", () => {
    const r = buildInsights([
      inv({ inviteId: "A", status: "NO_RESPONSE", reasonCode: "NO_RESPONSE_BOUNCED", finalFee: null }),
      inv({ inviteId: "B", status: "NO_RESPONSE", reasonCode: "NO_RESPONSE_AFTER_REMINDER", finalFee: null, engaged: false }),
      inv({ inviteId: "C", status: "DECLINED", reasonCode: "DECLINED_OPT_OUT", finalFee: null }),
      inv({ inviteId: "D", status: "DECLINED", reasonCode: "DECLINED_UNCLEAR_TWICE", finalFee: null }),
      inv({ inviteId: "E", status: "IN_PROGRESS", reasonCode: null, finalFee: null }),
    ]);
    const titles = r.map((x) => x.title).join(" | ");
    expect(titles).toContain("1 email address didn't work");
    expect(titles).not.toContain("never replied"); // 1 of 5 silent is below the 25% warning line
    expect(titles).toContain("asked not to be emailed");
    expect(titles).toContain("stayed unclear");
    expect(titles).toContain("1 creator still being chased");
  });

  it("warns when many creators stay silent", () => {
    const r = buildInsights([
      inv({ inviteId: "A", status: "NO_RESPONSE", reasonCode: "NO_RESPONSE_AFTER_REMINDER", finalFee: null, engaged: false }),
      inv({ inviteId: "B" }),
    ]);
    expect(r.map((x) => x.title)).toContain("1 of 2 creators never replied");
  });

  it("says everyone is accounted for when nothing is open", () => {
    expect(buildInsights([inv({})]).at(-1)?.title).toBe("Everyone is accounted for");
    expect(buildInsights([])).toEqual([]);
  });
});

describe("budget envelope", () => {
  it("adds up best case, worst case, committed and open exposure", () => {
    const b = budgetEnvelope([
      { status: "CONFIRMED", standardFee: 10000, maxFee: 14000, finalFee: 12000 },
      { status: "IN_PROGRESS", standardFee: 8000, maxFee: 11000, finalFee: null },
      { status: "DECLINED", standardFee: 9000, maxFee: 12000, finalFee: null },
    ]);
    expect(b).toEqual({ bestCase: 27000, worstCase: 37000, committed: 12000, stillOpenMax: 11000, savedVsMax: 2000 });
  });
});
