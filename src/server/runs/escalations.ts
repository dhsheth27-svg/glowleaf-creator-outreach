import { eq } from "drizzle-orm";
import { renderCreatorEmail } from "@/core/email/templates";
import type { OutOfScopeType } from "@/core/reply/types";
import { realNow } from "../clock";
import { settings } from "../config";
import { getDb } from "../db/client";
import { invitations } from "../db/schema";
import { dispatchOutbox, queue, replyAddress } from "../email/outbox";
import { invitationContext } from "./model";
import { loadInvitationForUpdate, recordEvent } from "./persist";

// The manager's call on an escalated request (the brief: "That is the manager's call").
// It records her decision and sends the creator a short, non-committal reply. It never changes the
// invitation's final status or the summary, which stay exactly as reported.

export type DecisionResult =
  | { ok: true; inviteId: string; decision: "APPROVED" | "DECLINED"; creatorEmailed: boolean }
  | { ok: false; status: number; code: string; message: string };

export async function decideEscalation(invitationId: string, decision: "approve" | "decline", note?: string | null): Promise<DecisionResult> {
  const db = await getDb();
  const result = await db.transaction(async (tx): Promise<DecisionResult> => {
    const loaded = await loadInvitationForUpdate(tx, invitationId);
    if (!loaded) return { ok: false, status: 404, code: "NOT_FOUND", message: "Invitation not found." };
    const { inv, creator, run } = loaded;
    if (inv.finalStatus !== "ESCALATED") return { ok: false, status: 409, code: "NOT_ESCALATED", message: "Only escalated invitations need a decision." };
    if (inv.escalationDecision) return { ok: false, status: 409, code: "ALREADY_DECIDED", message: `You already ${inv.escalationDecision === "APPROVED" ? "approved" : "declined"} this request.` };

    const value = decision === "approve" ? "APPROVED" : "DECLINED";
    const now = new Date(realNow() + run.clockOffsetSeconds * 1000);
    await tx.update(invitations).set({ escalationDecision: value, escalationNote: note?.slice(0, 500) ?? null, escalationDecidedAt: now, updatedAt: now }).where(eq(invitations.id, inv.id));

    // A creator who asked not to be emailed (moved to another channel) gets nothing.
    const items = (inv.escalationItems ?? []).filter((i): i is OutOfScopeType => i !== "CHANNEL");
    const emailCreator = inv.reasonCode !== "ESCALATED_CHANNEL" && items.length > 0;
    if (emailCreator) {
      const email = renderCreatorEmail(invitationContext(inv, creator), { kind: "ESCALATION_DECISION", approved: value === "APPROVED", items });
      await queue(tx, {
        runId: run.id, invitationId: inv.id, kind: "ESCALATION_DECISION", to: creator.email, from: settings.emailFrom,
        replyTo: replyAddress(inv.replyToken), subject: email.subject, textBody: email.text, htmlBody: email.html, feeInBody: null,
        idempotencyKey: `${inv.id}:ESCALATION_DECISION`, invitationVersion: inv.version,
      });
    }
    await recordEvent(tx, {
      runId: run.id, invitationId: inv.id, at: now, type: "ESCALATION_DECIDED", fromState: inv.state, toState: inv.state,
      explanation: `Manager ${value === "APPROVED" ? "approved" : "declined"} the request${note ? ` ("${note.slice(0, 120)}")` : ""}.${emailCreator ? " The creator was told." : " No email to the creator (they asked not to be emailed)."}`,
    });
    return { ok: true, inviteId: inv.inviteId, decision: value, creatorEmailed: emailCreator };
  });
  if (result.ok) {
    const [inv] = await db.select({ runId: invitations.runId }).from(invitations).where(eq(invitations.id, invitationId));
    await dispatchOutbox({ runId: inv.runId });
  }
  return result;
}
