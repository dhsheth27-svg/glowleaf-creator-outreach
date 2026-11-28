import { describe, expect, it } from "vitest";
import { isAutoReply } from "@/core/reply/autoReply";
import { isBounce } from "@/core/reply/bounce";
import { preprocess, stripQuoted, stripSignature } from "@/core/reply/preprocess";

const SUBJ = "[INV-001] Glowleaf x Riya Kapoor - Glow Serum Launch";
const raw = (text: string, extra: Partial<Parameters<typeof preprocess>[0]> = {}) =>
  preprocess({ from: "riya@example.com", subject: SUBJ, text, html: null, headers: {}, attachments: [], ...extra }, SUBJ);

describe("quote stripping (SPEC §10.4)", () => {
  it.each([
    ["Gmail", "Sounds good!\n\nOn Mon, 1 Dec 2026 at 10:00, Team Glowleaf <p@x.com> wrote:\n> Fee: ₹10,000\n> Thanks"],
    ["Gmail wrapped", "Sounds good!\n\nOn Mon, 1 Dec 2026 at 10:00 AM Glowleaf Partnerships <\np@x.com> wrote:\n\n> Fee: ₹10,000"],
    ["Outlook", "Sounds good!\n\nFrom: Glowleaf Partnerships <p@x.com>\nSent: Monday, December 1, 2026 10:00 AM\nTo: Riya\nSubject: " + SUBJ + "\n\nFee: ₹10,000"],
    ["Original message", "Sounds good!\n-----Original Message-----\nFee: ₹10,000"],
    ["Apple Mail", "Sounds good!\n\nSent from my iPhone\n\n> On 1 Dec 2026, at 10:00, Team Glowleaf wrote:\n> Fee: ₹10,000"],
    ["unprefixed copy", "Sounds good!\n\nHi Riya,\nI'm writing from Glowleaf, a skincare brand.\nFee: ₹10,000\nWarm regards,\nTeam Glowleaf"],
    ["subject line", "Sounds good!\n\n" + SUBJ + "\nFee: ₹10,000"],
    ["Hindi Gmail", "Sounds good!\n\nसोम, 1 दिस॰ 2026 को Team Glowleaf ने लिखा:\n> Fee: ₹10,000"],
  ])("%s", (_name, text) => {
    expect(raw(text).stripped).toBe("Sounds good!");
  });

  it("keeps the creator's own text with no quotes", () => {
    expect(stripQuoted("My rate is 18k.\nThanks for reaching out!")).toBe("My rate is 18k.\nThanks for reaching out!");
  });

  it("strips signatures but never a line with money", () => {
    expect(stripSignature("Yes, works for me\n\nThanks,\nRiya\n@riyaglows")).toBe("Yes, works for me\n");
    expect(stripSignature("Yes\n-- \nRiya Kapoor | Creator")).toBe("Yes");
    expect(stripSignature("Happy to\n\nRegards,\nRiya - rate 12k")).toBe("Happy to\n\nRegards,\nRiya - rate 12k");
    expect(stripSignature("Thanks!")).toBe("Thanks!");
  });

  it("falls back to HTML and records attachments", () => {
    const p = raw("", { text: null, html: "<div>Yes <b>12k</b> works</div><blockquote>old</blockquote><img src=x>", attachments: [{ filename: "rate-card.pdf", contentType: "application/pdf" }] });
    expect(p.stripped).toContain("works");
    expect(p.stripped).not.toContain("old");
    expect(p.attachmentNames).toEqual(["rate-card.pdf"]);
  });

  it("truncates to 4,000 characters", () => {
    expect(raw("a ".repeat(5000)).stripped.length).toBeLessThanOrEqual(4000);
  });
});

describe("auto-replies and bounces", () => {
  it("detects auto-replies from headers, subject or wording", () => {
    expect(isAutoReply({ "Auto-Submitted": "auto-replied" }, "Re", "x")).toBe(true);
    expect(isAutoReply({ "auto-submitted": "no" }, "Hello", "Yes please")).toBe(false);
    expect(isAutoReply({ "X-Autoreply": "yes" }, "", "")).toBe(true);
    expect(isAutoReply({ Precedence: "bulk" }, "", "")).toBe(true);
    expect(isAutoReply({}, "Automatic reply: " + SUBJ, "")).toBe(true);
    expect(isAutoReply({}, "Out of Office", "")).toBe(true);
    expect(isAutoReply({}, SUBJ, "I am out of the office until Monday.")).toBe(true);
    expect(isAutoReply({}, SUBJ, "I'm currently away and will respond when I return.")).toBe(true);
    expect(isAutoReply({}, SUBJ, "Yes I'm in! Away on a shoot next week though.")).toBe(false);
  });

  it("detects bounces", () => {
    expect(isBounce({ from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject: "x", headers: {} })).toBe(true);
    expect(isBounce({ from: "postmaster@outlook.com", subject: "x", headers: {} })).toBe(true);
    expect(isBounce({ from: "a@b.com", subject: "Undeliverable: " + SUBJ, headers: {} })).toBe(true);
    expect(isBounce({ from: "a@b.com", subject: "x", headers: { "Content-Type": "multipart/report; report-type=delivery-status" } })).toBe(true);
    expect(isBounce({ from: "riya@example.com", subject: SUBJ, headers: {} })).toBe(false);
  });
});
