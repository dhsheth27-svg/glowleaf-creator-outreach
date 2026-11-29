import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { createRun } from "@/server/runs/createRun";
import { decideEscalation } from "@/server/runs/escalations";
import { runToCompletion, simulateReply, findInvitation } from "@/server/runs/simulate";
import { creatorsDirectory, runStatus, summaryText } from "@/server/runs/status";
import { tickRun } from "@/server/scheduler/tick";
import { freshDb, roster, sentTo } from "./helpers";

let db: DB;
beforeEach(async () => {
  db = await freshDb();
});

const start = async (n: number) => {
  const r = await createRun(roster(n), "r.xlsx");
  if (r.kind !== "created") throw new Error("no run");
  await tickRun(r.runId);
  return r.runId;
};

describe("manager decisions on escalations", () => {
  it("approve: the creator gets one reply, the summary stays ESCALATED, a second decision is refused", async () => {
    const runId = await start(2);
    await simulateReply({ runId, inviteId: "INV-001", text: "Would you need category exclusivity?" });
    await simulateReply({ runId, inviteId: "INV-002", text: "Yes" });
    const before = await summaryText(runId, {});
    const inv = await findInvitation("INV-001", runId);
    const r = await decideEscalation(inv!.inv.id, "approve", "Fine for 30 days");
    expect(r).toMatchObject({ ok: true, decision: "APPROVED", creatorEmailed: true });
    const mail = (await sentTo(db, runId)).filter((m) => m.kind === "ESCALATION_DECISION");
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ status: "SIMULATED", subject: "[INV-001] Glowleaf x Creator 1 - Glow Serum Launch" });
    expect(mail[0].textBody).toContain("happy with your request about exclusivity");
    expect(mail[0].textBody).not.toMatch(/14,000|₹/);
    expect(await summaryText(runId, {})).toEqual(before);
    expect((await runStatus(runId))!.invitations[0]).toMatchObject({ status: "ESCALATED", escalationDecision: "APPROVED", escalationNote: "Fine for 30 days" });
    expect(await decideEscalation(inv!.inv.id, "decline")).toMatchObject({ ok: false, code: "ALREADY_DECIDED" });
  });

  it("decline after a channel opt-out sends nothing to the creator", async () => {
    const runId = await start(1);
    await simulateReply({ runId, inviteId: "INV-001", text: "Don't email me, WhatsApp only" });
    const inv = await findInvitation("INV-001", runId);
    expect(await decideEscalation(inv!.inv.id, "decline")).toMatchObject({ ok: true, creatorEmailed: false });
    expect((await sentTo(db, runId)).filter((m) => m.kind === "ESCALATION_DECISION")).toEqual([]);
  });

  it("only escalated invitations can be decided", async () => {
    const runId = await start(1);
    await simulateReply({ runId, inviteId: "INV-001", text: "Yes" });
    const inv = await findInvitation("INV-001", runId);
    expect(await decideEscalation(inv!.inv.id, "approve")).toMatchObject({ ok: false, code: "NOT_ESCALATED" });
  });
});

describe("run insights, budget and guardrail", () => {
  it("reports the budget envelope and the overpay guarantee", async () => {
    const runId = await start(3);
    await simulateReply({ runId, inviteId: "INV-001", text: "I'll do it for 12k" });
    await simulateReply({ runId, inviteId: "INV-002", text: "My rate is 20k" });
    await runToCompletion(runId);
    const s = (await runStatus(runId))!;
    expect(s.budget).toMatchObject({ bestCase: 30000, worstCase: 42000, committed: 12000, stillOpenMax: 0, savedVsMax: 2000 });
    expect(s.guardrail).toMatchObject({ confirmedAboveMax: 0, blockedOverMax: 0 });
    expect(s.guardrail.feeEmailsChecked).toBeGreaterThan(0);
    expect(s.insights[0].title).toBe("No deal closed above its approved maximum");
    expect(s.insights.at(-1)?.title).toBe("Everyone is accounted for");
  });
});

describe("creator history", () => {
  it("groups each creator's invitations across runs", async () => {
    const a = await start(2);
    await simulateReply({ runId: a, inviteId: "INV-001", text: "I'll do it for 12k" });
    await simulateReply({ runId: a, inviteId: "INV-002", text: "Please stop emailing me" });
    await runToCompletion(a);
    const rows = await creatorsDirectory();
    const c1 = rows.find((r) => r.email === "creator1@example.com")!;
    expect(c1).toMatchObject({ invitations: 1, confirmed: 1, agreedTotal: 12000, premiumPct: 20, confirmRate: 100, optedOut: false });
    expect(rows.find((r) => r.email === "creator2@example.com")).toMatchObject({ declined: 1, optedOut: true });
  });
});
