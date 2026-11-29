import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { REASON_TEXT, type ReasonCode } from "@/core/engine/reasons";
import { offerOnTable } from "@/core/engine/states";
import { buildSummaries, summaryLine, type FinalStatus } from "@/core/summary/build";
import { budgetEnvelope, buildInsights } from "@/core/insights";
import { realNow } from "../clock";
import { getDb } from "../db/client";
import { events, inboundEmails, invitations, messages, runCreators, runs, summaries, uploadAttempts } from "../db/schema";
import { stageLabel, toEngine } from "./model";

// SPEC §15.2 and the dashboard's data.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Accepts a run id or its 8-character token. */
export async function findRun(idOrToken: string) {
  const db = await getDb();
  const key = idOrToken.trim();
  const [run] = await db.select().from(runs).where(UUID.test(key) ? eq(runs.id, key) : eq(runs.token, key.toLowerCase())).limit(1);
  return run ?? null;
}

export async function latestRunId(): Promise<string | null> {
  const db = await getDb();
  const [r] = await db.select({ id: runs.id }).from(runs).orderBy(desc(runs.startedAt)).limit(1);
  return r?.id ?? null;
}

export async function runStatus(runId: string) {
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  if (!run) return null;
  const now = realNow() + run.clockOffsetSeconds * 1000;
  const rows = await db.select({ inv: invitations, c: runCreators }).from(invitations)
    .innerJoin(runCreators, eq(runCreators.id, invitations.creatorRef))
    .where(eq(invitations.runId, runId)).orderBy(asc(invitations.sortOrder));
  const sums = await db.select({ s: summaries, status: messages.status }).from(summaries).leftJoin(messages, eq(messages.id, summaries.messageId)).where(eq(summaries.runId, runId));
  const counts = { CONFIRMED: 0, DECLINED: 0, NO_RESPONSE: 0, ESCALATED: 0, IN_PROGRESS: 0 };
  for (const { inv } of rows) counts[(inv.finalStatus ?? "IN_PROGRESS") as keyof typeof counts]++;
  const sent = sums.filter((x) => x.s.sentAt);

  const [guard] = await db.select({
    feeEmails: sql<number>`count(*) filter (where ${messages.feeInBody} is not null)::int`,
    blockedOverMax: sql<number>`count(*) filter (where ${messages.status} = 'BLOCKED' and ${messages.lastError} like '%above the approved maximum%')::int`,
    blockedOther: sql<number>`count(*) filter (where ${messages.status} in ('BLOCKED','SUPPRESSED'))::int`,
  }).from(messages).where(eq(messages.runId, runId));
  const agreed = rows.filter((r) => r.inv.finalStatus === "CONFIRMED");
  const totalAgreed = agreed.reduce((s, r) => s + (r.inv.finalFee ?? 0), 0);
  const totalMax = agreed.reduce((s, r) => s + r.inv.maxFeeSnapshot, 0);

  return {
    ok: true as const,
    runId: run.id,
    token: run.token,
    filename: run.filename,
    campaigns: run.campaigns,
    status: run.status,
    startedAt: run.startedAt.toISOString(),
    completedAt: run.completedAt?.toISOString() ?? null,
    hardDeadlineAt: run.hardDeadlineAt.toISOString(),
    runClockNow: new Date(now).toISOString(),
    clockOffsetSeconds: run.clockOffsetSeconds,
    counts,
    summarySent: sent.length > 0 && sent.length === sums.length,
    summarySentAt: sent.length ? sent.map((x) => x.s.sentAt!.toISOString()).sort().at(-1)! : null,
    warnings: run.warnings,
    insights: buildInsights(rows.map(({ inv, c }) => ({
      inviteId: inv.inviteId, niche: c.niche, status: (inv.finalStatus ?? "IN_PROGRESS") as FinalStatus | "IN_PROGRESS", reasonCode: inv.reasonCode,
      standardFee: inv.standardFeeSnapshot, maxFee: inv.maxFeeSnapshot, finalFee: inv.finalFee, counterUsed: inv.counterUsed, engaged: inv.engaged,
      escalationItems: inv.escalationItems ?? [],
    }))),
    budget: budgetEnvelope(rows.map(({ inv }) => ({ status: (inv.finalStatus ?? "IN_PROGRESS") as FinalStatus | "IN_PROGRESS", standardFee: inv.standardFeeSnapshot, maxFee: inv.maxFeeSnapshot, finalFee: inv.finalFee }))),
    guardrail: {
      feeEmailsChecked: Number(guard.feeEmails),
      blockedOverMax: Number(guard.blockedOverMax),
      heldBack: Number(guard.blockedOther),
      confirmedAboveMax: rows.filter((r) => r.inv.finalStatus === "CONFIRMED" && (r.inv.finalFee ?? 0) > r.inv.maxFeeSnapshot).length,
    },
    metrics: {
      confirmed: agreed.length,
      confirmedAtStandard: agreed.filter((r) => r.inv.finalFee === r.inv.standardFeeSnapshot).length,
      totalAgreed,
      keptBelowMaximum: totalMax - totalAgreed,
      minutesToComplete: run.completedAt ? Math.round((run.completedAt.getTime() - run.startedAt.getTime()) / 60000) : null,
    },
    invitations: rows.map(({ inv, c }) => ({
      id: inv.id,
      inviteId: inv.inviteId,
      creatorId: c.creatorId,
      creatorName: c.name,
      creatorEmail: c.email,
      niche: c.niche,
      campaign: inv.campaign,
      product: inv.product,
      deliverables: inv.deliverables,
      postDeadline: inv.postDeadline,
      managerEmail: inv.managerEmail,
      standardFee: inv.standardFeeSnapshot,
      maxFee: inv.maxFeeSnapshot,
      status: inv.finalStatus ?? "IN_PROGRESS",
      state: inv.state,
      offerOnTable: inv.finalStatus ? null : offerOnTable(toEngine(inv)),
      finalFee: inv.finalFee,
      reasonCode: inv.reasonCode,
      reason: inv.reasonCode ? REASON_TEXT[inv.reasonCode as ReasonCode] ?? inv.reasonCode : stageLabel(inv, now),
      stage: stageLabel(inv, now),
      nextAction: inv.finalStatus ? null : inv.reminderSent ? "Close if still silent" : "Reminder",
      nextActionAt: inv.nextCheckAt?.toISOString() ?? null,
      escalationItems: inv.escalationItems ?? [],
      escalationDecision: inv.escalationDecision ?? null,
      escalationNote: inv.escalationNote ?? null,
      escalationDecidedAt: inv.escalationDecidedAt?.toISOString() ?? null,
      reasonCodeRaw: inv.reasonCode,
      flags: { counterUsed: inv.counterUsed, clarificationUsed: inv.clarificationUsed, reminderSent: inv.reminderSent, engaged: inv.engaged },
      outboundCount: inv.outboundCount,
      summaryLine: inv.finalStatus ? summaryLine({ inviteId: inv.inviteId, finalStatus: inv.finalStatus as FinalStatus, finalFee: inv.finalFee }) : null,
    })),
  };
}

export type RunStatus = NonNullable<Awaited<ReturnType<typeof runStatus>>>;

/** SPEC §13.4: the summary text, identical to the email(s). */
export async function summaryText(runId: string, opts: { manager?: string | null; preview?: boolean }) {
  const db = await getDb();
  const invs = await db.select().from(invitations).where(eq(invitations.runId, runId));
  const complete = invs.length > 0 && invs.every((i) => i.finalStatus);
  if (!complete && !opts.preview) return { complete: false as const };
  const groups = buildSummaries(invs
    .filter((i) => i.finalStatus || opts.preview)
    .map((i) => ({ inviteId: i.inviteId, sortOrder: i.sortOrder, managerEmail: i.managerEmail, finalStatus: (i.finalStatus ?? "NO_RESPONSE") as FinalStatus, finalFee: i.finalFee })));
  const selected = opts.manager ? groups.filter((g) => g.managerEmail.toLowerCase() === opts.manager!.toLowerCase()) : groups;
  const ordered = invs.filter((i) => selected.some((g) => g.inviteIds.includes(i.inviteId))).sort((a, b) => a.sortOrder - b.sortOrder);
  const lines = ordered.map((i) => summaryLine({ inviteId: i.inviteId, finalStatus: (i.finalStatus ?? "NO_RESPONSE") as FinalStatus, finalFee: i.finalFee }));
  return {
    complete: true as const,
    text: lines.join("\n"),
    groups: selected.map((g) => ({ managerEmail: g.managerEmail, lines: g.lines, body: g.body })),
    lines: ordered.map((i) => ({ inviteId: i.inviteId, status: i.finalStatus ?? "IN_PROGRESS", fee: i.finalStatus === "CONFIRMED" ? i.finalFee : null })),
  };
}

export async function runMessages(runId: string) {
  const db = await getDb();
  const out = await db.select().from(messages).where(eq(messages.runId, runId)).orderBy(asc(messages.createdAt), asc(messages.id));
  const inbound = await db.select().from(inboundEmails).where(eq(inboundEmails.routedRunId, runId)).orderBy(asc(inboundEmails.receivedAt));
  const invs = await db.select({ id: invitations.id, inviteId: invitations.inviteId }).from(invitations).where(eq(invitations.runId, runId));
  const inviteOf = new Map(invs.map((i) => [i.id, i.inviteId]));
  return {
    outbound: out.map((m) => ({
      id: m.id, direction: "OUT" as const, inviteId: m.invitationId ? inviteOf.get(m.invitationId) ?? null : null, kind: m.kind, to: m.to,
      subject: m.subject, text: m.textBody, status: m.status, feeInBody: m.feeInBody, createdAt: m.createdAt.toISOString(),
      sentAt: m.sentAt?.toISOString() ?? null, lastError: m.lastError,
    })),
    inbound: inbound.map((i) => ({
      id: i.id, direction: "IN" as const, inviteId: i.routedInvitationId ? inviteOf.get(i.routedInvitationId) ?? null : null, from: i.fromEmail,
      subject: i.subject, text: i.textRaw ?? "", stripped: i.strippedText, source: i.source, routingMethod: i.routingMethod,
      classifierSource: i.classifierSource, interpretation: i.mergedResult, rules: i.rulesResult, llm: i.llmResult, outcome: i.outcome,
      receivedAt: i.receivedAt.toISOString(),
    })),
  };
}

export async function runEvents(runId: string) {
  const db = await getDb();
  const invs = await db.select({ id: invitations.id, inviteId: invitations.inviteId }).from(invitations).where(eq(invitations.runId, runId));
  const inviteOf = new Map(invs.map((i) => [i.id, i.inviteId]));
  const rows = await db.select().from(events).where(eq(events.runId, runId)).orderBy(asc(events.at), asc(events.seq));
  return rows.map((e) => ({
    id: e.id, at: e.at.toISOString(), inviteId: e.invitationId ? inviteOf.get(e.invitationId) ?? null : null, type: e.type,
    fromState: e.fromState, toState: e.toState, explanation: e.explanation, detail: e.detail,
  }));
}

export async function listRuns(limit = 20) {
  const db = await getDb();
  const rs = await db.select().from(runs).orderBy(desc(runs.startedAt)).limit(limit);
  if (!rs.length) return [];
  const counts = await db.select({ runId: invitations.runId, status: invitations.finalStatus, n: sql<number>`count(*)::int` }).from(invitations)
    .where(inArray(invitations.runId, rs.map((r) => r.id))).groupBy(invitations.runId, invitations.finalStatus);
  return rs.map((r) => {
    const c = { CONFIRMED: 0, DECLINED: 0, NO_RESPONSE: 0, ESCALATED: 0, IN_PROGRESS: 0 };
    for (const x of counts.filter((x) => x.runId === r.id)) c[(x.status ?? "IN_PROGRESS") as keyof typeof c] += Number(x.n);
    return { runId: r.id, token: r.token, filename: r.filename, campaigns: r.campaigns, startedAt: r.startedAt.toISOString(), status: r.status, invitationCount: r.invitationCount, counts: c };
  });
}

export async function unmatchedInbox(limit = 50) {
  const db = await getDb();
  const rows = await db.select().from(inboundEmails).where(and(isNull(inboundEmails.routedInvitationId), eq(inboundEmails.routingMethod, "unrouted"))).orderBy(desc(inboundEmails.receivedAt)).limit(limit);
  return rows.map((r) => ({ id: r.id, from: r.fromEmail, subject: r.subject, text: (r.textRaw ?? "").slice(0, 2000), receivedAt: r.receivedAt.toISOString() }));
}

export async function recentRejections(limit = 10) {
  const db = await getDb();
  return db.select({ filename: uploadAttempts.filename, receivedAt: uploadAttempts.receivedAt, errors: uploadAttempts.errors }).from(uploadAttempts)
    .where(eq(uploadAttempts.result, "VALIDATION_FAILED")).orderBy(desc(uploadAttempts.receivedAt)).limit(limit);
}

/** Totals across every run, for the home and runs dashboards. */
export async function portfolioStats() {
  const db = await getDb();
  const since = new Date(realNow() - 13 * 86_400_000);
  const [runRow] = await db.select({
    runs: sql<number>`count(*)::int`,
    complete: sql<number>`count(*) filter (where ${runs.status} = 'COMPLETE')::int`,
    avgMinutes: sql<number | null>`round(avg(extract(epoch from (${runs.completedAt} - ${runs.startedAt})) / 60) filter (where ${runs.completedAt} is not null))::int`,
  }).from(runs);
  const byStatus = await db.select({ status: invitations.finalStatus, n: sql<number>`count(*)::int` }).from(invitations).groupBy(invitations.finalStatus);
  const [money] = await db.select({
    agreed: sql<number>`coalesce(sum(${invitations.finalFee}), 0)::int`,
    approvedMax: sql<number>`coalesce(sum(${invitations.maxFeeSnapshot}), 0)::int`,
    atStandard: sql<number>`count(*) filter (where ${invitations.finalFee} = ${invitations.standardFeeSnapshot})::int`,
  }).from(invitations).where(eq(invitations.finalStatus, "CONFIRMED"));
  const [mail] = await db.select({ sent: sql<number>`count(*) filter (where ${messages.status} in ('SENT','SIMULATED'))::int`, blocked: sql<number>`count(*) filter (where ${messages.status} = 'BLOCKED')::int` }).from(messages);
  const [reads] = await db.select({ replies: sql<number>`count(*)::int`, ai: sql<number>`count(*) filter (where ${inboundEmails.classifierSource} = 'llm+rules')::int` }).from(inboundEmails);
  const perDay = await db.select({
    day: sql<string>`to_char(${runs.startedAt} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`,
    n: sql<number>`count(*)::int`,
  }).from(runs).where(sql`${runs.startedAt} >= ${since}`).groupBy(sql`1`);

  const counts = { CONFIRMED: 0, DECLINED: 0, NO_RESPONSE: 0, ESCALATED: 0, IN_PROGRESS: 0 };
  for (const r of byStatus) counts[(r.status ?? "IN_PROGRESS") as keyof typeof counts] += Number(r.n);
  const invitationsTotal = Object.values(counts).reduce((a, b) => a + b, 0);
  const finals = invitationsTotal - counts.IN_PROGRESS;
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(realNow() - (13 - i) * 86_400_000);
    return { day: d, label: new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }), value: Number(perDay.find((p) => p.day === d)?.n ?? 0) };
  });
  return {
    runs: Number(runRow.runs),
    runsComplete: Number(runRow.complete),
    avgMinutesToComplete: runRow.avgMinutes == null ? null : Number(runRow.avgMinutes),
    invitations: invitationsTotal,
    counts,
    confirmRate: finals ? Math.round((counts.CONFIRMED / finals) * 100) : null,
    agreed: Number(money.agreed),
    keptBelowMax: Number(money.approvedMax) - Number(money.agreed),
    atStandard: Number(money.atStandard),
    emailsSent: Number(mail.sent),
    emailsBlocked: Number(mail.blocked),
    repliesRead: Number(reads.replies),
    repliesReadByAi: Number(reads.ai),
    runsPerDay: days,
  };
}

export type PortfolioStats = Awaited<ReturnType<typeof portfolioStats>>;


/** Every creator across every run, grouped by email: the manager's creator history (4 campaigns a month). */
export async function creatorsDirectory() {
  const db = await getDb();
  const rows = await db.select({
    email: runCreators.emailNorm,
    name: sql<string>`(array_agg(${runCreators.name} order by ${runs.startedAt} desc))[1]`,
    niche: sql<string>`(array_agg(${runCreators.niche} order by ${runs.startedAt} desc))[1]`,
    invitations: sql<number>`count(${invitations.id})::int`,
    confirmed: sql<number>`count(*) filter (where ${invitations.finalStatus} = 'CONFIRMED')::int`,
    declined: sql<number>`count(*) filter (where ${invitations.finalStatus} = 'DECLINED')::int`,
    noResponse: sql<number>`count(*) filter (where ${invitations.finalStatus} = 'NO_RESPONSE')::int`,
    escalated: sql<number>`count(*) filter (where ${invitations.finalStatus} = 'ESCALATED')::int`,
    inProgress: sql<number>`count(*) filter (where ${invitations.finalStatus} is null)::int`,
    countered: sql<number>`count(*) filter (where ${invitations.counterUsed})::int`,
    optedOut: sql<number>`count(*) filter (where ${invitations.reasonCode} in ('DECLINED_OPT_OUT','DECLINED_OPT_OUT_OTHER_INVITATION','DECLINED_PREVIOUSLY_OPTED_OUT'))::int`,
    agreedTotal: sql<number>`coalesce(sum(${invitations.finalFee}) filter (where ${invitations.finalStatus} = 'CONFIRMED'), 0)::int`,
    standardOfConfirmed: sql<number>`coalesce(sum(${invitations.standardFeeSnapshot}) filter (where ${invitations.finalStatus} = 'CONFIRMED'), 0)::int`,
    lastStandard: sql<number>`(array_agg(${invitations.standardFeeSnapshot} order by ${runs.startedAt} desc))[1]`,
    lastMax: sql<number>`(array_agg(${invitations.maxFeeSnapshot} order by ${runs.startedAt} desc))[1]`,
    lastSeen: sql<string>`max(${runs.startedAt})`,
  })
    .from(runCreators)
    .innerJoin(runs, eq(runs.id, runCreators.runId))
    .innerJoin(invitations, eq(invitations.creatorRef, runCreators.id))
    .groupBy(runCreators.emailNorm)
    .orderBy(sql`max(${runs.startedAt}) desc`)
    .limit(500);
  return rows.map((r) => {
    const finished = Number(r.invitations) - Number(r.inProgress);
    return {
      email: r.email, name: r.name, niche: r.niche, invitations: Number(r.invitations), confirmed: Number(r.confirmed), declined: Number(r.declined),
      noResponse: Number(r.noResponse), escalated: Number(r.escalated), inProgress: Number(r.inProgress), countered: Number(r.countered),
      optedOut: Number(r.optedOut) > 0, agreedTotal: Number(r.agreedTotal),
      premiumPct: Number(r.standardOfConfirmed) ? Math.round(((Number(r.agreedTotal) - Number(r.standardOfConfirmed)) / Number(r.standardOfConfirmed)) * 100) : null,
      confirmRate: finished ? Math.round((Number(r.confirmed) / finished) * 100) : null,
      standardFee: Number(r.lastStandard), maxFee: Number(r.lastMax), lastSeen: new Date(r.lastSeen).toISOString(),
    };
  });
}

export type CreatorRow = Awaited<ReturnType<typeof creatorsDirectory>>[number];
