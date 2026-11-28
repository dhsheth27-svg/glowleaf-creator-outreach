import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { renderCreatorEmail, renderValidationError } from "@/core/email/templates";
import { creatorSubject } from "@/core/email/subjects";
import { issue, type Issue } from "@/core/workbook/errors";
import { parseWorkbook } from "@/core/workbook/parse";
import { dateInZone, realNow } from "../clock";
import { parseConfig, settings } from "../config";
import { getDb } from "../db/client";
import { invitations, runCreators, runs, suppressions, uploadAttempts } from "../db/schema";
import { env } from "../env";
import { queue, replyAddress } from "../email/outbox";
import { recordEvent } from "./persist";

// SPEC §7, §15.1: validate everything first; only a clean file creates a run and queues invitations,
// all in one transaction.

const B32 = "abcdefghijklmnopqrstuvwxyz234567";
export const token = (len: number) => Array.from(randomBytes(len), (b) => B32[b % 32]).join("");
export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export type UploadOutcome =
  | { kind: "invalid"; httpStatus: number; body: ValidationFailure }
  | { kind: "valid"; httpStatus: 200; body: { ok: true; status: "VALID"; warnings: Issue[]; invitationCount: number } }
  | { kind: "created" | "duplicate"; httpStatus: 201 | 200; runId: string; body: RunCreated };

export type ValidationFailure = {
  ok: false; status: "VALIDATION_FAILED"; message: string; errorCount: number; warningCount: number;
  errors: Issue[]; warnings: Issue[]; emailedTo: string[];
};

export type RunCreated = {
  ok: true; status: "RUNNING"; runId: string; token: string; filename: string; invitationCount: number; warnings: Issue[];
  invitations: { inviteId: string; creatorId: string; creatorEmail: string; status: string; stage: string }[];
  links: { dashboard: string; status: string; summary: string };
  duplicateOf?: string;
};

export function validationFailure(errors: Issue[], warnings: Issue[], emailedTo: string[] = []): ValidationFailure {
  const n = errors.length;
  return {
    ok: false, status: "VALIDATION_FAILED",
    message: `Your roster has ${n} problem${n === 1 ? "" : "s"}, so no emails were sent. Fix ${n === 1 ? "it" : "them"} and upload again.`,
    errorCount: n, warningCount: warnings.length, errors, warnings, emailedTo,
  };
}

export const noFileFailure = () =>
  validationFailure([issue("ERR_NO_FILE", {}, "No file was uploaded.", "Choose your roster workbook (.xlsx) and upload it.")], []);

async function createdBody(runId: string, duplicateOf?: string): Promise<RunCreated> {
  const db = await getDb();
  const [run] = await db.select().from(runs).where(eq(runs.id, runId));
  const rows = await db.select({ inv: invitations, c: runCreators }).from(invitations)
    .innerJoin(runCreators, eq(runCreators.id, invitations.creatorRef))
    .where(eq(invitations.runId, runId)).orderBy(invitations.sortOrder);
  return {
    ok: true, status: "RUNNING", runId, token: run.token, filename: run.filename, invitationCount: run.invitationCount,
    warnings: run.warnings as Issue[],
    invitations: rows.map(({ inv, c }) => ({
      inviteId: inv.inviteId, creatorId: c.creatorId, creatorEmail: c.email,
      status: inv.finalStatus ?? "PENDING", stage: inv.finalStatus ? inv.reasonCode ?? inv.finalStatus : "INVITE_SENT",
    })),
    links: { dashboard: `/runs/${runId}`, status: `/api/runs/${runId}`, summary: `/api/runs/${runId}/summary` },
    ...(duplicateOf ? { duplicateOf } : {}),
  };
}

export async function createRun(bytes: Uint8Array, filename: string, opts: { dryRun?: boolean } = {}): Promise<UploadOutcome> {
  const db = await getDb();
  const now = realNow();
  const hash = sha256(bytes);
  const name = (filename || "roster.xlsx").replace(/[\r\n]/g, " ").slice(0, 200);
  const parsed = parseWorkbook(bytes, { today: dateInZone(now, env.APP_TIMEZONE), config: parseConfig() });

  if (parsed.errors.length) {
    const recipients = [...new Set(parsed.invitations.map((i) => i.managerEmail.toLowerCase()).filter(Boolean))];
    if (!recipients.length && env.OPS_ALERT_EMAIL) recipients.push(env.OPS_ALERT_EMAIL);
    const [attempt] = await db.insert(uploadAttempts).values({ fileSha256: hash, filename: name, result: "VALIDATION_FAILED", errors: parsed.errors, warnings: parsed.warnings }).returning();
    const emailedTo = env.SEND_VALIDATION_EMAIL && !opts.dryRun ? recipients : [];
    for (const to of emailedTo) {
      const e = renderValidationError(name, parsed.errors, parsed.warnings);
      await queue(db, { runId: null, invitationId: null, kind: "VALIDATION_ERROR", to, from: settings.emailFrom, replyTo: null, subject: e.subject, textBody: e.text, htmlBody: e.html, feeInBody: null, idempotencyKey: `validation:${attempt.id}:${to}` });
    }
    return { kind: "invalid", httpStatus: env.VALIDATION_ERROR_HTTP_STATUS, body: validationFailure(parsed.errors, parsed.warnings, emailedTo) };
  }

  if (opts.dryRun) {
    await db.insert(uploadAttempts).values({ fileSha256: hash, filename: name, result: "VALID_DRY_RUN", warnings: parsed.warnings });
    return { kind: "valid", httpStatus: 200, body: { ok: true, status: "VALID", warnings: parsed.warnings, invitationCount: parsed.invitations.length } };
  }

  const created = await db.transaction(async (tx) => {
    // Serialise identical uploads so a double-click can't start two runs (SPEC §15.1).
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${hash}))`);
    const recent = await tx.select({ id: runs.id }).from(runs)
      .where(and(eq(runs.fileSha256, hash), gte(runs.createdAt, new Date(now - env.DOUBLE_SUBMIT_WINDOW_SECONDS * 1000))))
      .orderBy(desc(runs.createdAt)).limit(1);
    if (recent.length) {
      await tx.insert(uploadAttempts).values({ fileSha256: hash, filename: name, result: "DUPLICATE_SUBMIT", runId: recent[0].id });
      return { duplicateOf: recent[0].id as string, runId: null };
    }

    const warnings = [...parsed.warnings];
    let optedOut = new Set<string>();
    if (settings.suppressionScope === "global") {
      const emails = parsed.creators.map((c) => c.emailNorm);
      const rows = emails.length ? await tx.select({ e: suppressions.emailNorm }).from(suppressions).where(and(isNull(suppressions.runId), inArray(suppressions.emailNorm, emails))) : [];
      optedOut = new Set(rows.map((r) => r.e));
      for (const e of optedOut) warnings.push(issue("W_CREATOR_PREVIOUSLY_OPTED_OUT", { value: e }, `${e} asked not to be emailed before, so their invitations are closed without an email.`, "No action needed."));
    }

    const [run] = await tx.insert(runs).values({
      token: token(8), filename: name, fileSha256: hash, startedAt: new Date(now), createdAt: new Date(now), hardDeadlineAt: new Date(now + settings.hardFinalizeMs),
      warnings, invitationCount: parsed.invitations.length, campaigns: [...new Set(parsed.invitations.map((i) => i.campaign))],
    }).returning();

    const creatorRows = await tx.insert(runCreators).values(parsed.creators.map((c) => ({
      runId: run.id, creatorId: c.creatorId, name: c.name, email: c.email, emailNorm: c.emailNorm, niche: c.niche,
      standardFee: c.standardFee, maxFee: c.maxFee, rowNumber: c.rowNumber,
    }))).returning();
    const byId = new Map(creatorRows.map((c) => [c.creatorId.toLowerCase(), c]));

    for (const i of parsed.invitations) {
      const c = byId.get(i.creatorId.toLowerCase())!;
      const blocked = optedOut.has(c.emailNorm);
      const [inv] = await tx.insert(invitations).values({
        runId: run.id, creatorRef: c.id, inviteId: i.inviteId, replyToken: token(10), campaign: i.campaign, product: i.product,
        deliverables: i.deliverables, postDeadline: i.postDeadline, managerEmail: i.managerEmail, rowNumber: i.rowNumber, sortOrder: i.sortOrder,
        state: blocked ? "DECLINED" : "PENDING_SEND", finalStatus: blocked ? "DECLINED" : null, reasonCode: blocked ? "DECLINED_PREVIOUSLY_OPTED_OUT" : null,
        finalizedAt: blocked ? new Date(now) : null, finalVersion: blocked ? 0 : null,
        standardFeeSnapshot: c.standardFee, maxFeeSnapshot: c.maxFee, currentOffer: c.standardFee,
        threadSubject: creatorSubject(i.inviteId, c.name, i.campaign), nextCheckAt: blocked ? null : new Date(now + settings.hardFinalizeMs),
      }).returning();
      if (blocked) {
        await recordEvent(tx, { runId: run.id, invitationId: inv.id, at: new Date(now), type: "PREVIOUSLY_OPTED_OUT", toState: "DECLINED", explanation: "This creator asked not to be emailed in an earlier campaign. Closed without an email." });
        continue;
      }
      const email = renderCreatorEmail({ inviteId: i.inviteId, creatorName: c.name, niche: c.niche, campaign: i.campaign, product: i.product, deliverables: i.deliverables, postDeadline: i.postDeadline }, { kind: "INVITE", fee: c.standardFee });
      await queue(tx, {
        runId: run.id, invitationId: inv.id, kind: "INVITE", to: c.email, from: settings.emailFrom, replyTo: replyAddress(inv.replyToken),
        subject: email.subject, textBody: email.text, htmlBody: email.html, feeInBody: email.feeInBody, idempotencyKey: `${inv.id}:INVITE:1`, invitationVersion: 0,
      });
      await recordEvent(tx, { runId: run.id, invitationId: inv.id, at: new Date(now), type: "INVITE_QUEUED", toState: "PENDING_SEND", explanation: `Invitation queued: ${i.deliverables} by ${i.postDeadline} at the standard fee.` });
    }
    await recordEvent(tx, { runId: run.id, at: new Date(now), type: "RUN_CREATED", explanation: `Roster ${name} accepted: ${parsed.invitations.length} invitation(s), ${parsed.warnings.length} warning(s).` });
    await tx.insert(uploadAttempts).values({ fileSha256: hash, filename: name, result: "ACCEPTED", runId: run.id, warnings });
    return { runId: run.id as string, duplicateOf: null };
  });

  if (created.duplicateOf) {
    return { kind: "duplicate", httpStatus: 200, runId: created.duplicateOf, body: await createdBody(created.duplicateOf, created.duplicateOf) };
  }
  return { kind: "created", httpStatus: 201, runId: created.runId!, body: await createdBody(created.runId!) };
}
