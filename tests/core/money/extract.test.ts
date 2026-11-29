import { describe, expect, it } from "vitest";
import { extractAmounts } from "@/core/money/normalize";

const amounts = (t: string) => extractAmounts(t).map((a) => a.amount);
const one = (t: string) => {
  const a = extractAmounts(t);
  expect(a, t).toHaveLength(1);
  return a[0];
};

describe("extractAmounts: formats (SPEC §10.8)", () => {
  it.each([
    ["12000", 12000], ["12,000", 12000], ["1,20,000", 120000], ["12000.00", 12000], ["₹12000", 12000], ["₹ 12,000", 12000],
    ["Rs 12000", 12000], ["Rs. 12,000/-", 12000], ["rs.12000", 12000], ["INR 12000", 12000], ["12k", 12000], ["12K", 12000],
    ["12.5k", 12500], ["12 k", 12000], ["12 thousand", 12000], ["twelve thousand", 12000], ["twelve and a half thousand", 12500],
    ["1.2L", 120000], ["1.2 lakh", 120000], ["1.2 lakhs", 120000], ["1.2 lac", 120000], ["1 crore", 10000000],
    ["12 hazaar", 12000], ["das hazaar", 10000], ["twenty-five thousand", 25000], ["12000 rupees", 12000],
    ["१२००० रुपये", 12000],
  ])("%s -> %d", (text, value) => expect(one(`My fee is ${text} for this.`).amount).toBe(value));

  it.each([
    ["12-15k", 12000, 15000], ["12k–15k", 12000, 15000], ["between 12 and 15k", 12000, 15000],
    ["12 to 15 thousand", 12000, 15000], ["₹12,000 - ₹15,000", 12000, 15000], ["10000-12000", 10000, 12000],
  ])("range %s", (text, lo, hi) => {
    const a = one(`Thinking ${text} would work`);
    expect(a).toMatchObject({ isRange: true, rangeMin: lo, rangeMax: hi, amount: lo });
  });

  it("flags at least / GST / per item", () => {
    expect(one("at least 15k").atLeast).toBe(true);
    expect(one("minimum 15k please").atLeast).toBe(true);
    expect(one("15k + GST").plusGst).toBe(true);
    expect(one("15k plus GST").plusGst).toBe(true);
    expect(one("15k incl. GST").inclGst).toBe(true);
    for (const t of ["8k per reel", "8k/reel", "8k each", "8k per story", "8k per post"]) expect(one(t).perItem, t).toBe(true);
    expect(extractAmounts("8k per reel, 3k per story").every((a) => a.perItem)).toBe(true);
  });

  it("marks currency", () => {
    expect(one("$200").currency).toBe("OTHER");
    expect(one("USD 200").currency).toBe("OTHER");
    expect(one("€150").currency).toBe("OTHER");
    expect(one("200 dollars").currency).toBe("OTHER");
    expect(one("₹200").currency).toBe("INR");
    expect(one("12k").currency).toBe("unknown");
  });

  it("marks bare numbers as not explicit", () => {
    expect(one("can do 12")).toMatchObject({ amount: 12, explicit: false });
    expect(one("12k").explicit).toBe(true);
  });
});

describe("extractAmounts: ignores non-fees", () => {
  it.each([
    "Posting on 15 Dec works", "Deadline 2026-12-15 is fine", "Can post by 15/12", "post on the 20th instead?",
    "I have 400k followers", "9% engagement rate", "2M views last month", "Call me at 9876543210",
    "WhatsApp me on +91 98765 43210", "1 reel and 2 stories is fine", "I'll need 3 months usage", "around 5pm",
    "re: INV-001 and C001", "Dec 15 works", "December 15, 2026", "15 May 2027", "3-month ad usage", "for 30 days",
    "WhatsApp me on 98XXXXXXXX",
  ])("%s", (text) => expect(amounts(text)).toEqual([]));

  it("finds the fee next to follower counts and dates", () => {
    expect(amounts("400k followers, 9% engagement. Rate is 12k.")).toEqual([12000]);
    expect(amounts("I have 380k followers and 3 brands offering 22k. 18k is my lowest.")).toEqual([22000, 18000]);
    expect(amounts("Can do 12k if posting is on 15 Dec")).toEqual([12000]);
    expect(amounts("My rate for a reel + 2 stories is ₹20,000.")).toEqual([20000]);
  });

  it("lists both numbers in 'usually 15 but for you 13'", () => {
    expect(amounts("Usually 15k but for you I can do 13k")).toEqual([15000, 13000]);
  });

  it("keeps 14 in '14 maybe'", () => {
    expect(amounts("ok 14 maybe")).toEqual([14]);
  });

  it("never throws on junk", () => {
    for (const t of ["", "₹", "k", "-", "1,", ".5k", "a".repeat(5000), "12".repeat(400), "1-2-3-4-5"]) {
      expect(() => extractAmounts(t)).not.toThrow();
    }
  });
});

describe("follower counts by platform", () => {
  it("ignores '120k on IG' and similar", () => {
    expect(amounts("Skincare Creator | 120k on IG")).toEqual([]);
    expect(amounts("50k insta, 2M youtube")).toEqual([]);
    expect(amounts("I'll do it for 12k\n\nRiya\n120k on IG")).toEqual([12000]);
  });
});
