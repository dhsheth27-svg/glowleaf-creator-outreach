// SPEC §11.3: exact subjects. Plain ASCII separators; never "Re:" or "Fwd:".

const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();

/** Identical for every message in an invitation's thread. */
export const creatorSubject = (inviteId: string, creatorName: string, campaign: string) =>
  `[${inviteId}] Glowleaf x ${oneLine(creatorName)} - ${oneLine(campaign)}`;

export const escalationSubject = (inviteId: string) => `ESCALATION [${inviteId}]`;
export const SUMMARY_SUBJECT = "Creator outreach summary";
export const validationSubject = (problems: number, filename: string) =>
  `Upload rejected: ${problems} problem(s) found in ${oneLine(filename)}`;

/** Dispatch-time guard (SPEC §11.5): does this subject satisfy the contract for its kind? */
export function subjectIsValid(kind: string, subject: string, inviteId: string | null): boolean {
  if (kind === "SUMMARY") return subject === SUMMARY_SUBJECT;
  if (kind === "ESCALATION_MANAGER") return inviteId != null && subject === escalationSubject(inviteId);
  if (kind === "VALIDATION_ERROR") return /^Upload rejected: \d+ problem\(s\) found in /.test(subject);
  return inviteId != null && subject.startsWith(`[${inviteId}]`) && !/[\r\n]/.test(subject);
}
