import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { DB } from "@/server/db/client";
import { invitations, messages, summaries, suppressions } from "@/server/db/schema";
import { createRun } from "@/server/runs/createRun";
import { processInbound } from "@/server/runs/processInbound";
import { advanceClock, advanceToNext, runToCompletion, simulateBounce, simulateReply } from "@/server/runs/simulate";
import { runStatus, summaryText } from "@/server/runs/status";
import { checkRunCompletion } from "@/server/runs/finalize";
import { tickRun } from "@/server/scheduler/tick";
import { fixture, freshDb, roster, sentTo } from "./helpers";

let db: DB;
beforeEach(async () => {
  db = await freshDb();
});

const start = async (bytes: Uint8Array, name = "roster.xlsx") => {
  const r = await createRun(bytes, name);
  if (r.kind !== "created") throw new Error(JSON.stringify(r.body).slice(0, 500));
  await tickRun(r.runId);
  return r.runId;
};

describe("upload", () => {
  it("valid template: one run, one invite sent, waiting for a reply", async () => {
    const r = await createRun(fixture("valid/01_template_example.xlsx"), "Glowleaf_Input_Template.xlsx");
    expect(r.kind).toBe("created");
    if (r.kind !== "created") return;
    expect(r.body).toMatchObject({ ok: true, status: "RUNNING", invitationCount: 1, invitations: [{ inviteId: "INV-001", creatorId: "C001", creatorEmail: "riya.kapoor@example.com" }] });
    await tickRun(r.runId);
    const out = await sentTo(db, r.runId);
    expect(out.map((m) => [m.kind, m.status, m.subject])).toEqual([["INVITE", "SIMULATED", "[INV-001] Glowleaf x Riya Kapoor - Glow Serum Launch"]]);
    const s = await runStatus(r.runId);
    expect(s?.invitations[0]).toMatchObject({ state: "WAIT_INITIAL", offerOnTable: 10000, status: "IN_PROGRESS" });
  });

  it("every invalid fixture: all errors reported, zero creator emails, no run", async () => {
    for (const f of ["invalid/23_unknown_creator.xlsx", "invalid/44_many_errors_combined.xlsx", "invalid/45_not_excel.csv", "invalid/48_empty_zero_bytes.xlsx"]) {
      const r = await createRun(fixture(f), f);
      expect(r.kind, f).toBe("invalid");
      if (r.kind !== "invalid") continue;
      expect(r.httpStatus).toBe(422);
      expect(r.body.errorCount).toBe(r.body.errors.length);
      expect(r.body.message).toMatch(/no emails were sent/i);
    }
    const all = await db.select().from(messages);
    expect(all.every((m) => m.kind === "VALIDATION_ERROR")).toBe(true);
  });

  it("emails the validation errors to the manager", async () => {
    const r = await createRun(fixture("invalid/23_unknown_creator.xlsx"), "bad.xlsx");
    expect(r.kind === "invalid" && r.body.emailedTo).toEqual(["manager@example.com"]);
    const [m] = await db.select().from(messages);
    expect(m).toMatchObject({ kind: "VALIDATION_ERROR", subject: "Upload rejected: 1 problem(s) found in bad.xlsx", to: "manager@example.com" });
  });

  it("double submit within the window returns the first run", async () => {
    const bytes = roster(2);
    const a = await createRun(bytes, "a.xlsx");
    const b = await createRun(bytes, "a.xlsx");
    expect(b.kind).toBe("duplicate");
    expect(a.kind === "created" && b.kind === "duplicate" && b.runId).toBe(a.kind === "created" ? a.runId : "");
  });

  it("dry run validates without creating anything", async () => {
    const r = await createRun(roster(3), "x.xlsx", { dryRun: true });
    expect(r).toMatchObject({ kind: "valid", body: { ok: true, status: "VALID", invitationCount: 3 } });
    expect(await db.select().from(messages)).toEqual([]);
  });
});

describe("the brief, end to end", () => {
  it("produces the brief's exact summary", async () => {
    const runId = await start(roster(4));
    await simulateReply({ runId, inviteId: "INV-001", text: "I'll do it for 12k" });
    await simulateReply({ runId, inviteId: "INV-002", text: "Not interested, thanks" });
    const esc = await simulateReply({ runId, inviteId: "INV-004", text: "Would you need category exclusivity?" });
    expect(esc).toMatchObject({ newState: "ESCALATED", status: "ESCALATED" });
    // INV-003 stays silent: reminder, then no response
    await runToCompletion(runId);

    const s = await runStatus(runId);
    expect(s?.status).toBe("COMPLETE");
    const sum = await summaryText(runId, {});
    expect(sum.complete && sum.text).toBe("INV-001 | CONFIRMED | 12000\nINV-002 | DECLINED | -\nINV-003 | NO_RESPONSE | -\nINV-004 | ESCALATED | -");

    const out = await sentTo(db, runId);
    const summary = out.filter((m) => m.kind === "SUMMARY");
    expect(summary).toHaveLength(1);
    expect(summary[0]).toMatchObject({ subject: "Creator outreach summary", to: "manager@example.com", textBody: sum.complete ? sum.text : "", htmlBody: "" });
    const escalation = out.filter((m) => m.kind === "ESCALATION_MANAGER");
    expect(escalation.map((m) => m.subject)).toEqual(["ESCALATION [INV-004]"]);
    expect(escalation[0].sentAt!.getTime()).toBeLessThan(summary[0].sentAt!.getTime());
    const inv3 = out.filter((m) => m.invitationId && m.subject.startsWith("[INV-003]")).map((m) => m.kind);
    expect(inv3).toEqual(["INVITE", "REMINDER"]);
    for (const m of out.filter((m) => !["SUMMARY", "ESCALATION_MANAGER"].includes(m.kind))) expect(m.subject.startsWith("[INV-00")).toBe(true);
  });

  it("two managers -> two summaries, each in file order", async () => {
    const runId = await start(roster(4, { manager: (i) => (i % 2 ? "priya@example.com" : "neha@example.com") }));
    for (const id of ["INV-001", "INV-002", "INV-003", "INV-004"]) await simulateReply({ runId, inviteId: id, text: "Yes" });
    const out = (await sentTo(db, runId)).filter((m) => m.kind === "SUMMARY");
    expect(out.map((m) => [m.to, m.textBody])).toEqual([
      ["priya@example.com", "INV-001 | CONFIRMED | 10000\nINV-003 | CONFIRMED | 10000"],
      ["neha@example.com", "INV-002 | CONFIRMED | 10000\nINV-004 | CONFIRMED | 10000"],
    ]);
  });

  it("never sends a second summary, however often completion is checked", async () => {
    const runId = await start(roster(1));
    await simulateReply({ runId, inviteId: "INV-001", text: "yes" });
    await Promise.all([checkRunCompletion(runId), checkRunCompletion(runId), tickRun(runId)]);
    expect((await sentTo(db, runId)).filter((m) => m.kind === "SUMMARY")).toHaveLength(1);
    expect(await db.select().from(summaries)).toHaveLength(1);
  });
});

describe("negotiation through the database", () => {
  it("counter at the max, then acceptance", async () => {
    const runId = await start(roster(1));
    const a = await simulateReply({ runId, inviteId: "INV-001", text: "My rate is 18k" });
    expect(a).toMatchObject({ newState: "WAIT_COUNTER", emailsQueued: [{ kind: "COUNTER" }] });
    expect(a && "emailsQueued" in a && a.emailsQueued[0].text).toContain("₹14,000");
    const b = await simulateReply({ runId, inviteId: "INV-001", text: "ok" });
    expect(b).toMatchObject({ newState: "CONFIRMED", finalFee: 14000, runComplete: true });
  });

  it("opt-out: zero emails afterwards and other invitations closed", async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["creator_id", "name", "email", "niche", "standard_fee", "max_fee"], ["C1", "Riya", "riya@example.com", "Skincare", 10000, 14000]]), "Creators");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"], ["INV-001", "C1", "Serum", "1 Reel", "2027-01-15", "m@example.com"], ["INV-002", "C1", "Sunscreen", "1 Reel", "2027-01-15", "m@example.com"]]), "Invitations");
    const runId = await start(new Uint8Array(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer));
    const before = (await sentTo(db, runId)).length;
    await simulateReply({ runId, inviteId: "INV-001", text: "Please stop emailing me" });
    const rows = await db.select().from(invitations).where(eq(invitations.runId, runId));
    expect(rows.map((r) => [r.inviteId, r.reasonCode]).sort()).toEqual([["INV-001", "DECLINED_OPT_OUT"], ["INV-002", "DECLINED_OPT_OUT_OTHER_INVITATION"]]);
    expect(await db.select().from(suppressions)).toHaveLength(1);
    await advanceClock(runId, 3 * 3600);
    const creatorMail = (await sentTo(db, runId)).filter((m) => m.to === "riya@example.com" && m.status !== "SUPPRESSED");
    expect(creatorMail).toHaveLength(before);
    const sum = await summaryText(runId, {});
    expect(sum.complete && sum.text).toBe("INV-001 | DECLINED | -\nINV-002 | DECLINED | -");
  });

  it("bounce -> NO_RESPONSE right away", async () => {
    const runId = await start(roster(1));
    const r = await simulateBounce({ runId, inviteId: "INV-001" });
    expect(r).toMatchObject({ newState: "NO_RESPONSE", status: "NO_RESPONSE" });
  });

  it("duplicate webhook delivery is processed once", async () => {
    const runId = await start(roster(1));
    const s = await runStatus(runId);
    const msg = { source: "resend" as const, providerEmailId: "re_123", rfcMessageId: "<abc@mail>", from: "creator1@example.com", to: [], cc: [], subject: "[INV-001] Glowleaf x Creator 1 - Glow Serum Launch", text: "Yes", html: null, headers: {}, attachments: [] };
    const [a, b] = await Promise.all([processInbound(msg), processInbound(msg)]);
    expect([a.duplicate, b.duplicate].sort()).toEqual([false, true]);
    expect(s).toBeTruthy();
    const confirms = (await sentTo(db, runId)).filter((m) => m.kind === "CONFIRM");
    expect(confirms).toHaveLength(1);
  });

  it("two replies at once on one invitation serialise", async () => {
    const runId = await start(roster(1));
    await Promise.all([
      simulateReply({ runId, inviteId: "INV-001", text: "My rate is 18k" }),
      simulateReply({ runId, inviteId: "INV-001", text: "My rate is 20k" }),
    ]);
    const kinds = (await sentTo(db, runId)).map((m) => m.kind);
    expect(kinds.filter((k) => k === "COUNTER")).toHaveLength(1);
    expect(kinds.filter((k) => k === "DECLINE_OVER_MAX")).toHaveLength(1);
  });

  it("routes a real reply by subject + sender when there is no token", async () => {
    const runId = await start(roster(2));
    const r = await processInbound({ source: "resend", from: "Creator 2 <creator2@example.com>", to: ["partnerships@example.com"], cc: [], subject: "Re: [INV-002] Glowleaf x Creator 2 - Glow Serum Launch", text: "Yes!\n\nOn Mon, Team Glowleaf wrote:\n> Fee: ₹10,000", html: null, headers: {}, attachments: [] });
    expect(r).toMatchObject({ routed: true, inviteId: "INV-002", newState: "CONFIRMED" });
    expect(runId).toBeTruthy();
  });

  it("unknown senders land in the unmatched inbox", async () => {
    await start(roster(1));
    const r = await processInbound({ source: "resend", from: "stranger@example.com", to: [], cc: [], subject: "hello", text: "hi", html: null, headers: {}, attachments: [] });
    expect(r).toMatchObject({ routed: false });
  });
});

describe("clock", () => {
  it("fast-forward to the next event fires the reminder, then the close", async () => {
    const runId = await start(roster(1));
    await advanceToNext(runId);
    expect((await sentTo(db, runId)).map((m) => m.kind)).toEqual(["INVITE", "REMINDER"]);
    await advanceToNext(runId);
    const s = await runStatus(runId);
    expect(s?.invitations[0]).toMatchObject({ status: "NO_RESPONSE", reasonCode: "NO_RESPONSE_AFTER_REMINDER" });
    expect(s?.status).toBe("COMPLETE");
  });

  it("the hard cut-off closes everything and sends the summary", async () => {
    const runId = await start(roster(3));
    await simulateReply({ runId, inviteId: "INV-002", text: "Hmm" });
    await advanceClock(runId, 100 * 60);
    const s = await runStatus(runId);
    expect(s?.counts.IN_PROGRESS).toBe(0);
    expect(s?.summarySent).toBe(true);
  });
});
