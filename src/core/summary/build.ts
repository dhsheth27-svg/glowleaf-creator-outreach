// SPEC §13: the manager summary. Exact format, file order, one email per manager.

export type FinalStatus = "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED";

export type SummaryInput = {
  inviteId: string;
  sortOrder: number;
  managerEmail: string;
  finalStatus: FinalStatus | null;
  finalFee: number | null;
};

export type SummaryGroup = { managerEmail: string; lines: string[]; body: string; inviteIds: string[] };

/** "INV-001 | CONFIRMED | 12000" — fee only for CONFIRMED, as a bare integer; "-" otherwise. */
export function summaryLine(i: Pick<SummaryInput, "inviteId" | "finalStatus" | "finalFee">): string {
  if (!i.finalStatus) throw new Error(`Invitation ${i.inviteId} is not final`);
  const fee = i.finalStatus === "CONFIRMED" && i.finalFee != null ? String(Math.trunc(i.finalFee)) : "-";
  return `${i.inviteId} | ${i.finalStatus} | ${fee}`;
}

/** Groups by manager (case-insensitive), keeps file order inside each group and across groups. */
export function buildSummaries(invitations: SummaryInput[]): SummaryGroup[] {
  const sorted = [...invitations].sort((a, b) => a.sortOrder - b.sortOrder);
  const groups = new Map<string, SummaryGroup>();
  for (const inv of sorted) {
    const key = inv.managerEmail.trim().toLowerCase();
    if (!groups.has(key)) groups.set(key, { managerEmail: inv.managerEmail.trim(), lines: [], body: "", inviteIds: [] });
    const g = groups.get(key)!;
    g.lines.push(summaryLine(inv));
    g.inviteIds.push(inv.inviteId);
  }
  for (const g of groups.values()) g.body = g.lines.join("\n");
  return [...groups.values()];
}

export const allFinal = (invitations: Pick<SummaryInput, "finalStatus">[]) =>
  invitations.length > 0 && invitations.every((i) => i.finalStatus != null);
