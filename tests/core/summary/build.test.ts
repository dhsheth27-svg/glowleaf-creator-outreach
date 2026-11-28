import { describe, expect, it } from "vitest";
import { allFinal, buildSummaries, summaryLine } from "@/core/summary/build";

describe("summary (SPEC §13.1)", () => {
  it("matches the brief's example exactly", () => {
    const [g] = buildSummaries([
      { inviteId: "INV-003", sortOrder: 2, managerEmail: "manager@example.com", finalStatus: "NO_RESPONSE", finalFee: null },
      { inviteId: "INV-001", sortOrder: 0, managerEmail: "manager@example.com", finalStatus: "CONFIRMED", finalFee: 12000 },
      { inviteId: "INV-004", sortOrder: 3, managerEmail: "manager@example.com", finalStatus: "ESCALATED", finalFee: null },
      { inviteId: "INV-002", sortOrder: 1, managerEmail: "manager@example.com", finalStatus: "DECLINED", finalFee: null },
    ]);
    expect(g.body).toBe("INV-001 | CONFIRMED | 12000\nINV-002 | DECLINED | -\nINV-003 | NO_RESPONSE | -\nINV-004 | ESCALATED | -");
    expect(g.body).not.toMatch(/\s$/);
  });

  it("groups by manager (case-insensitive) in file order", () => {
    const groups = buildSummaries([
      { inviteId: "A", sortOrder: 0, managerEmail: "Priya@x.com", finalStatus: "CONFIRMED", finalFee: 9000 },
      { inviteId: "B", sortOrder: 1, managerEmail: "neha@x.com", finalStatus: "DECLINED", finalFee: null },
      { inviteId: "C", sortOrder: 2, managerEmail: "priya@X.com ", finalStatus: "CONFIRMED", finalFee: 15000 },
    ]);
    expect(groups.map((g) => [g.managerEmail, g.body])).toEqual([
      ["Priya@x.com", "A | CONFIRMED | 9000\nC | CONFIRMED | 15000"],
      ["neha@x.com", "B | DECLINED | -"],
    ]);
  });

  it("never prints a fee for non-confirmed, and fees are bare integers", () => {
    expect(summaryLine({ inviteId: "X", finalStatus: "DECLINED", finalFee: 5000 })).toBe("X | DECLINED | -");
    expect(summaryLine({ inviteId: "X", finalStatus: "CONFIRMED", finalFee: 120000 })).toBe("X | CONFIRMED | 120000");
    expect(() => summaryLine({ inviteId: "X", finalStatus: null, finalFee: null })).toThrow();
  });

  it("knows when everything is final", () => {
    expect(allFinal([])).toBe(false);
    expect(allFinal([{ finalStatus: "ESCALATED" }, { finalStatus: "CONFIRMED" }])).toBe(true);
    expect(allFinal([{ finalStatus: "ESCALATED" }, { finalStatus: null }])).toBe(false);
  });
});
