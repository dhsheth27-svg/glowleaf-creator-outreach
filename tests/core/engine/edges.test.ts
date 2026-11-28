import { describe, expect, it } from "vitest";
import { decide } from "@/core/engine/decide";
import { newInvitation, offerOnTable, type EngineInvitation } from "@/core/engine/states";
import { evaluateTimers, markInviteSent } from "@/core/engine/timers";
import { escalationReason } from "@/core/engine/reasons";
import type { ReplyInterpretation } from "@/core/reply/types";
import { DEFAULT_ENGINE_CONFIG, MIN, T0, setup } from "./harness";

const blank: ReplyInterpretation = {
  isBounce: false, isAutoReply: false, optOut: false, alternateChannelOnly: false, decline: false, accept: false, fee: null,
  outOfScope: [], questions: [], injectionAttempt: false, confidence: 0.9, empty: false, language: "en", summary: "",
};
const fee = (amount: number, o: Partial<NonNullable<ReplyInterpretation["fee"]>> = {}): ReplyInterpretation["fee"] => ({
  amount, firm: true, rangeMin: null, rangeMax: null, basis: "total", currency: "INR", plusGst: false, raw: String(amount), ...o,
});

describe("engine edge paths", () => {
  it("escalation during a lock-in describes the floated offer", () => {
    const s = setup();
    s.reply("Could you do around 12-13k?");
    s.reply("Do you need exclusivity?");
    const m = s.managerEmails[0];
    expect(m.type === "EMAIL_MANAGER_ESCALATION" && m.negotiation).toBe("No fee agreed yet. Offer on the table: ₹12,000.");
  });

  it("escalation after the counter says we countered", () => {
    const s = setup();
    s.reply("My rate is 20k");
    s.reply("14k is ok if you give me exclusivity fee too");
    const m = s.managerEmails[0];
    expect(m.type === "EMAIL_MANAGER_ESCALATION" && m.negotiation).toContain("We had countered at ₹14,000.");
  });

  it("naming the floated fee firmly during a lock-in -> ACCEPTED_LOCK_IN", () => {
    const s = setup();
    s.reply("Could you do around 12-13k?");
    s.reply("12k works");
    expect(s.inv).toMatchObject({ state: "CONFIRMED", finalFee: 12000, reasonCode: "ACCEPTED_LOCK_IN" });
  });

  it("a zero fee is barter", () => {
    const s = setup();
    s.decideWith({ ...blank, fee: fee(0) });
    expect(s.inv.reasonCode).toBe("ESCALATED_BARTER");
  });

  it("shorthand that is above the maximum even when scaled -> counter", () => {
    const s = setup();
    s.reply("can do 20");
    expect(s.last()).toEqual({ kind: "COUNTER", fee: 14000 });
  });

  it("per-item or GST asks above the maximum go straight to the counter", () => {
    const a = setup();
    a.reply("16k per reel");
    expect(a.last().kind).toBe("COUNTER");
    const b = setup();
    b.reply("15k + GST");
    expect(b.last().kind).toBe("COUNTER");
  });

  it("a range with no upper bound still reads well", () => {
    const s = setup();
    const d = s.decideWith({ ...blank, fee: fee(12000, { firm: false, rangeMin: 12000, rangeMax: null }) });
    expect(d.events[0].explanation).toContain("₹12,000–₹12,000");
  });

  it("scale clarification then yes, below standard -> ACCEPTED_ASK_BELOW_STANDARD", () => {
    const s = setup();
    s.reply("can do 8");
    s.reply("yes");
    expect(s.inv).toMatchObject({ state: "CONFIRMED", finalFee: 8000, reasonCode: "ACCEPTED_ASK_BELOW_STANDARD" });
  });

  it("scale clarification then yes, within max -> ACCEPTED_ASK_WITHIN_MAX", () => {
    const s = setup();
    s.reply("can do 12");
    s.reply("yes");
    expect(s.inv.reasonCode).toBe("ACCEPTED_ASK_WITHIN_MAX");
  });

  it.each([
    ["clarify", "Hmm"],
    ["lock-in", "Could you do 12k?"],
    ["counter", "My rate is 20k"],
    ["channel note", "WhatsApp me on 98xxxxxx"],
    ["info answer", "What's the product?"],
  ])("loop guard blocks a %s and closes the invitation", (_name, text) => {
    const s = setup({ config: { maxOutboundPerInvitation: 1 } });
    const d = s.reply(text);
    expect(s.inv).toMatchObject({ state: "DECLINED", reasonCode: "DECLINED_LOOP_GUARD" });
    expect(d.actions.filter((a) => a.type === "EMAIL_CREATOR")).toEqual([]);
  });

  it("final emails are skipped quietly when the email limit is reached", () => {
    const s = setup({ config: { maxOutboundPerInvitation: 1 } });
    s.reply("Yes");
    expect(s.inv).toMatchObject({ state: "CONFIRMED", finalFee: 10000 });
    expect(s.sent).toHaveLength(1);
  });

  it("post-decline policy: plain yes confirms the maximum; vague or tiny numbers don't", () => {
    const run = (r: ReplyInterpretation) => {
      const s = setup({ config: { postDeclineAcceptPolicy: "confirm_max" } });
      s.reply("My rate is 18k");
      s.reply("16k final");
      s.decideWith(r);
      return s.inv;
    };
    expect(run({ ...blank, accept: true })).toMatchObject({ state: "CONFIRMED", finalFee: 14000 });
    expect(run({ ...blank, fee: fee(13000, { firm: false }) }).state).toBe("DECLINED");
    expect(run({ ...blank, fee: fee(14, { firm: true }) }).state).toBe("DECLINED");
    expect(run({ ...blank, fee: fee(13000, { firm: false }), accept: true })).toMatchObject({ state: "CONFIRMED", finalFee: 13000 });
    expect(run({ ...blank, accept: true, isAutoReply: true }).state).toBe("DECLINED");
  });

  it("refuses to confirm or state a fee above the maximum even from a corrupted state", () => {
    const inv: EngineInvitation = { ...newInvitation(10000, 14000), state: "WAIT_INITIAL", currentOffer: 20000, lastOutboundAt: T0, outboundCount: 1 };
    const ctx = { now: T0, config: DEFAULT_ENGINE_CONFIG, summarySent: false };
    expect(() => decide(inv, { ...blank, accept: true }, ctx)).toThrow(/above the maximum/);
    expect(() => decide(inv, { ...blank, alternateChannelOnly: true }, ctx)).toThrow(/above the maximum/);
  });

  it("maps escalation reasons", () => {
    expect(escalationReason("CHANNEL")).toBe("ESCALATED_CHANNEL");
    expect(escalationReason("EXTRA_COSTS")).toBe("ESCALATED_OTHER");
    expect(escalationReason("AD_USAGE")).toBe("ESCALATED_AD_USAGE");
  });

  it("offer on the table", () => {
    expect(offerOnTable({ state: "WAIT_LOCK_IN", pendingFee: 12000, currentOffer: 10000 })).toBe(12000);
    expect(offerOnTable({ state: "WAIT_CLARIFICATION", pendingFee: 12000, currentOffer: 10000 })).toBe(12000);
    expect(offerOnTable({ state: "WAIT_COUNTER", pendingFee: 12000, currentOffer: 14000 })).toBe(14000);
  });
});

describe("timer edge paths", () => {
  it.each([
    ["Could you do 12k?", "lock_in", 12000],
    ["Hmm", "clarification", 10000],
    ["can do 12", "lock_in", 12000],
    ["What's the product?", "after_info", 10000],
    ["WhatsApp me on 98xxxxxx", "after_info", 10000],
  ])("reminder after '%s' restates the pending question (%s)", (text, stage, fee) => {
    const s = setup();
    s.reply(text);
    s.advance(25 * MIN);
    expect(s.last()).toEqual({ kind: "REMINDER", stage, fee });
  });

  it("a reminder used earlier means later silence closes without another reminder", () => {
    const s = setup();
    s.advance(20 * MIN); // reminder
    s.advance(2 * MIN);
    s.reply("My rate is 18k"); // counter, two minutes after the reminder
    s.advance(24 * MIN);
    expect(s.inv.state).toBe("WAIT_COUNTER");
    s.advance(1 * MIN);
    expect(s.inv).toMatchObject({ state: "DECLINED", reasonCode: "DECLINED_SILENT_AFTER_ENGAGEMENT" });
    expect(s.sent.filter((e) => e.kind === "REMINDER")).toHaveLength(1);
  });

  it("no reminder once the email limit is reached", () => {
    const s = setup({ config: { maxOutboundPerInvitation: 1 } });
    s.advance(20 * MIN);
    expect(s.inv).toMatchObject({ state: "NO_RESPONSE", reasonCode: "NO_RESPONSE_AFTER_REMINDER" });
    expect(s.sent).toHaveLength(1);
  });

  it("reports when to wake up next", () => {
    const s = setup();
    expect(s.advance(5 * MIN).nextCheckAt).toBe(T0 + 20 * MIN);
    expect(s.advance(15 * MIN).nextCheckAt).toBe(T0 + 45 * MIN);
    expect(s.advance(5 * MIN).nextCheckAt).toBe(T0 + 45 * MIN);
  });

  it("an unsent invitation only waits for the cut-off; final ones never wake", () => {
    const fresh = newInvitation(10000, 14000);
    expect(evaluateTimers(fresh, T0, DEFAULT_ENGINE_CONFIG, T0 + 100 * MIN).nextCheckAt).toBe(T0 + 100 * MIN);
    expect(evaluateTimers({ ...fresh, state: "CONFIRMED" }, T0, DEFAULT_ENGINE_CONFIG, T0).nextCheckAt).toBeNull();
    expect(markInviteSent({ ...fresh, state: "WAIT_INITIAL" }, T0)).toEqual({});
  });
});
