import { describe, expect, it } from "vitest";
import { formatDate, humanList } from "@/core/email/format";
import { creatorSubject, escalationSubject, SUMMARY_SUBJECT, subjectIsValid, validationSubject } from "@/core/email/subjects";
import {
  renderCreatorEmail, renderEscalation, renderSummary, renderValidationError,
  type CreatorEmailSpec, type InvitationContext,
} from "@/core/email/templates";
import { issue } from "@/core/workbook/errors";

const ctx: InvitationContext = {
  inviteId: "INV-001", creatorName: "Riya Kapoor", niche: "Skincare", campaign: "Glow Serum Launch",
  product: null, deliverables: "1 Reel and 2 Stories", postDeadline: "2026-12-15",
};
const M = 14000;

const ALL: CreatorEmailSpec[] = [
  { kind: "INVITE", fee: 10000 },
  ...(["initial", "lock_in", "counter", "clarification", "after_info"] as const).map((stage) => ({ kind: "REMINDER" as const, stage, fee: 10000 })),
  ...(["default", "scale", "per_item", "currency", "gst"] as const).map((variant) => ({ kind: "CLARIFY" as const, variant, fee: 10000, amount: 12000 })),
  { kind: "LOCK_IN_REQUEST", fee: 12000 },
  { kind: "COUNTER", fee: M },
  { kind: "CONFIRM", fee: 12000, acknowledgeQuestions: true },
  { kind: "DECLINE_OVER_MAX", fee: M },
  { kind: "DECLINE_THANKS" },
  { kind: "UNCLEAR_CLOSE" },
  { kind: "ESCALATION_HOLD", items: ["EXCLUSIVITY", "AD_USAGE"] },
  { kind: "INFO_ANSWER", fee: 10000, topics: ["PRODUCT", "CAMPAIGN", "DELIVERABLES", "DEADLINE", "FEE", "LOGISTICS", "OTHER"] },
  { kind: "CHANNEL_NOTE", fee: 10000 },
  { kind: "ESCALATION_DECISION", approved: true, items: ["AD_USAGE"] },
  { kind: "ESCALATION_DECISION", approved: false, items: ["EXCLUSIVITY", "PAYMENT_TERMS"] },
];

describe("subjects (SPEC §11.3)", () => {
  it("every creator email starts with [invite_id] and is identical across the thread", () => {
    const subjects = new Set(ALL.map((s) => renderCreatorEmail(ctx, s).subject));
    expect([...subjects]).toEqual(["[INV-001] Glowleaf x Riya Kapoor - Glow Serum Launch"]);
    for (const s of ALL) {
      const subject = renderCreatorEmail(ctx, s).subject;
      expect(subject.startsWith("[INV-001]")).toBe(true);
      expect(subject).not.toMatch(/^(re|fwd?):/i);
      expect(subjectIsValid(s.kind, subject, "INV-001")).toBe(true);
    }
  });
  it("manager subjects are exact", () => {
    expect(escalationSubject("INV-004")).toBe("ESCALATION [INV-004]");
    expect(SUMMARY_SUBJECT).toBe("Creator outreach summary");
    expect(validationSubject(3, "roster.xlsx")).toBe("Upload rejected: 3 problem(s) found in roster.xlsx");
    expect(creatorSubject("INV-9", "A\nB", "C")).toBe("[INV-9] Glowleaf x A B - C");
  });
  it("the guard rejects bad subjects", () => {
    expect(subjectIsValid("COUNTER", "Re: [INV-001] x", "INV-001")).toBe(false);
    expect(subjectIsValid("SUMMARY", "Creator Outreach Summary", null)).toBe(false);
    expect(subjectIsValid("ESCALATION_MANAGER", "ESCALATION [INV-002]", "INV-001")).toBe(false);
    expect(subjectIsValid("VALIDATION_ERROR", "Upload rejected: 2 problem(s) found in x.xlsx", null)).toBe(true);
  });
});

describe("bodies (SPEC §11.4, §11.6)", () => {
  it("never use unsubscribe / opt out / stop, never emojis, always sign off", () => {
    for (const s of ALL) {
      const { text, html } = renderCreatorEmail(ctx, s);
      expect(text, s.kind).not.toMatch(/unsubscribe|opt[\s-]?out|\bstop\b/i);
      expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(text.endsWith("Warm regards,\nTeam Glowleaf")).toBe(true);
      expect(html).not.toMatch(/<img|<a |https?:|<style|<link/);
    }
  });

  it("only COUNTER and DECLINE_OVER_MAX mention the maximum", () => {
    for (const s of ALL) {
      const { text, feeInBody } = renderCreatorEmail(ctx, s);
      if (s.kind === "COUNTER" || s.kind === "DECLINE_OVER_MAX") {
        expect(text).toContain("₹14,000");
        expect(feeInBody).toBe(M);
      } else {
        expect(text, s.kind).not.toMatch(/14,000|maximum|ceiling|budget limit/i);
      }
    }
  });

  it("ESCALATION_HOLD neither agrees nor refuses", () => {
    const { text } = renderCreatorEmail(ctx, { kind: "ESCALATION_HOLD", items: ["EXCLUSIVITY", "AD_USAGE", "BARTER", "PAYMENT_TERMS", "TERMS_CHANGE", "CONTENT_REUSE", "EXTRA_COSTS", "OTHER"] });
    const forbidden = ["yes", "agree", "agreed", "approve", "approved", "fine", "sure", "no problem", "okay", "unfortunately", "cannot", "can't", "unable", "decline", "reject", "not possible", "won't"];
    for (const w of forbidden) expect(text.toLowerCase(), w).not.toMatch(new RegExp(`\\b${w.replace("'", "'")}\\b`));
    expect(text).toContain("exclusivity and using your content in ads".split(" and ")[0]);
  });

  it("formats rupees and dates the Indian way", () => {
    const invite = renderCreatorEmail({ ...ctx, product: "Vitamin C Serum" }, { kind: "INVITE", fee: 120000 });
    expect(invite.text).toContain("Fee: ₹1,20,000");
    expect(invite.text).toContain("Posting deadline: 15 December 2026");
    expect(invite.text).toContain("Hi Riya,");
    expect(invite.text).toContain("for Vitamin C Serum");
    expect(formatDate("2027-03-05")).toBe("5 March 2027");
    expect(humanList(["a", "b", "c"])).toBe("a, b and c");
  });

  it("states the fee it mentions, for the dispatch guard", () => {
    expect(renderCreatorEmail(ctx, { kind: "CLARIFY", variant: "scale", fee: 10000, amount: 12000 }).feeInBody).toBe(12000);
    expect(renderCreatorEmail(ctx, { kind: "DECLINE_THANKS" }).feeInBody).toBeNull();
  });
});

describe("manager emails", () => {
  it("escalation email has the headline, facts, words and next step", () => {
    const e = renderEscalation({
      inviteId: "INV-004", creatorName: "Riya Kapoor", creatorEmail: "riya@example.com", campaign: "Glow Serum Launch", product: null,
      deliverables: "1 Reel and 2 Stories", postDeadline: "2026-12-15", standardFee: 10000, maxFee: 14000, items: ["AD_USAGE"],
      quotes: ["I'd want rights for ads"], creatorWords: "12k works but I'd want rights for ads billed separately",
      negotiation: "No fee agreed yet. Creator also proposed ₹12,000, within the maximum.", creatorWasNotified: true,
    });
    expect(e.subject).toBe("ESCALATION [INV-004]");
    expect(e.text.split("\n")[0]).toBe("Riya Kapoor has asked about using your content in ads, which the invitation doesn't cover. This needs your decision.");
    expect(e.text).toContain("Approved maximum: ₹14,000");
    expect(e.text).toContain("Nothing has been agreed or refused. Reply to the creator directly at riya@example.com, quoting [INV-004].");
  });

  it("summary email body is exactly the lines", () => {
    const s = renderSummary("INV-001 | CONFIRMED | 12000\nINV-002 | DECLINED | -");
    expect(s).toEqual({ subject: "Creator outreach summary", text: "INV-001 | CONFIRMED | 12000\nINV-002 | DECLINED | -", html: "", feeInBody: null });
  });

  it("validation email lists every error and says nothing was sent", () => {
    const errors = [
      issue("ERR_SHEET_MISSING", {}, "The workbook has no \"Creators\" sheet.", "Add it."),
      issue("ERR_MANAGER_EMAIL_MISSING", { sheet: "Invitations", row: 3 }, "manager_email is blank.", "Fill it in."),
    ];
    const e = renderValidationError("roster.xlsx", errors, []);
    expect(e.subject).toBe("Upload rejected: 2 problem(s) found in roster.xlsx");
    expect(e.text).toContain("1. The workbook has no \"Creators\" sheet.");
    expect(e.text).toContain("2. Invitations sheet, row 3: manager_email is blank.");
    expect(e.text).toContain("No emails were sent to any creator.");
  });
});
