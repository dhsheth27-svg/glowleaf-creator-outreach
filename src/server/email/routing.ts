import { and, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { Q } from "../db/client";
import { invitations, messages, runCreators, runs } from "../db/schema";

// SPEC §10.3: which invitation does an inbound email belong to? Most specific proof first.

export type RouteMethod = "gmail_thread" | "reply_token" | "in_reply_to" | "subject_and_sender" | "sender_only" | "unrouted";
export type Route = { invitationId: string | null; method: RouteMethod; senderMatchesCreator: boolean | null };

// The manager's reply to an escalation or summary is hers, not the creator's: never route by those threads.
const MANAGER_KINDS = ["ESCALATION_MANAGER", "SUMMARY", "VALIDATION_ERROR"];

const addr = (s: string) => (s.match(/<([^>]+)>/)?.[1] ?? s).trim().toLowerCase();

export async function routeInbound(q: Q, m: {
  from: string; to: string[]; cc: string[]; subject: string; headers: Record<string, string>;
}): Promise<Route> {
  const sender = addr(m.from);
  const header = (name: string) => Object.entries(m.headers).find(([k]) => k.toLowerCase() === name)?.[1] ?? "";
  const senderOf = async (invitationId: string) => {
    const [r] = await q.select({ e: runCreators.emailNorm }).from(invitations).innerJoin(runCreators, eq(runCreators.id, invitations.creatorRef)).where(eq(invitations.id, invitationId));
    return r?.e === sender;
  };

  // 0. Gmail thread the app started (replies and Gmail's own bounce notices stay in it)
  const thread = header("x-gmail-thread-id");
  if (thread) {
    const [msg] = await q.select({ inv: messages.invitationId }).from(messages)
      .where(and(eq(messages.providerThreadId, thread), sql`${messages.invitationId} IS NOT NULL`, notInArray(messages.kind, MANAGER_KINDS))).orderBy(desc(messages.createdAt)).limit(1);
    if (msg?.inv) return { invitationId: msg.inv, method: "gmail_thread", senderMatchesCreator: await senderOf(msg.inv) };
  }

  // 1. reply+{token}@ address
  const addresses = [...m.to, ...m.cc, header("delivered-to"), header("x-original-to")].map(addr);
  for (const a of addresses) {
    const t = a.match(/^reply\+([a-z2-7]{10})@/)?.[1];
    if (!t) continue;
    const [inv] = await q.select({ id: invitations.id }).from(invitations).where(eq(invitations.replyToken, t)).limit(1);
    if (inv) return { invitationId: inv.id, method: "reply_token", senderMatchesCreator: await senderOf(inv.id) };
  }

  // 2. threading headers
  const ids = `${header("in-reply-to")} ${header("references")}`.match(/<[^>]+>/g) ?? [];
  if (ids.length) {
    const [msg] = await q.select({ inv: messages.invitationId }).from(messages)
      .where(and(inArray(messages.rfcMessageId, ids), sql`${messages.invitationId} IS NOT NULL`, notInArray(messages.kind, MANAGER_KINDS))).orderBy(desc(messages.createdAt)).limit(1);
    if (msg?.inv) return { invitationId: msg.inv, method: "in_reply_to", senderMatchesCreator: await senderOf(msg.inv) };
  }

  // 3. [INVITE_ID] in the subject + sender is that invitation's creator
  const tags = [...m.subject.matchAll(/\[([^\]\r\n]{1,40})\]/g)].map((x) => x[1].trim().toLowerCase());
  if (tags.length) {
    const candidates = await q.select({ id: invitations.id, final: invitations.finalStatus, started: runs.startedAt }).from(invitations)
      .innerJoin(runCreators, eq(runCreators.id, invitations.creatorRef)).innerJoin(runs, eq(runs.id, invitations.runId))
      .where(and(inArray(sql`lower(${invitations.inviteId})`, tags), eq(runCreators.emailNorm, sender)))
      .orderBy(desc(runs.startedAt)).limit(20);
    const pick = candidates.find((c) => !c.final) ?? candidates[0];
    if (pick) return { invitationId: pick.id, method: "subject_and_sender", senderMatchesCreator: true };
  }

  // 4. sender has exactly one open invitation in running runs
  const open = await q.select({ id: invitations.id }).from(invitations)
    .innerJoin(runCreators, eq(runCreators.id, invitations.creatorRef)).innerJoin(runs, eq(runs.id, invitations.runId))
    .where(and(eq(runCreators.emailNorm, sender), isNull(invitations.finalStatus), eq(runs.status, "RUNNING"))).limit(2);
  if (open.length === 1) return { invitationId: open[0].id, method: "sender_only", senderMatchesCreator: true };

  return { invitationId: null, method: "unrouted", senderMatchesCreator: null };
}
