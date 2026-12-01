import { sql } from "drizzle-orm";
import {
  boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, date,
} from "drizzle-orm/pg-core";

// SPEC §8. All timestamps are timestamptz. Invitation timestamps are on the run clock (SPEC §14.4).
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const created = () => ts("created_at").notNull().defaultNow();
const updated = () => ts("updated_at").notNull().defaultNow();

export const runs = pgTable("runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  token: text("token").notNull().unique(),
  filename: text("filename").notNull(),
  fileSha256: text("file_sha256").notNull(),
  status: text("status").$type<"RUNNING" | "COMPLETE">().notNull().default("RUNNING"),
  startedAt: ts("started_at").notNull(),
  completedAt: ts("completed_at"),
  hardDeadlineAt: ts("hard_deadline_at").notNull(),
  clockOffsetSeconds: integer("clock_offset_seconds").notNull().default(0),
  lastTickAt: ts("last_tick_at"),
  warnings: jsonb("warnings").$type<unknown[]>().notNull().default([]),
  invitationCount: integer("invitation_count").notNull(),
  campaigns: jsonb("campaigns").$type<string[]>().notNull().default([]),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("runs_sha_idx").on(t.fileSha256, t.createdAt)]);

export const runCreators = pgTable("run_creators", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  creatorId: text("creator_id").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  emailNorm: text("email_norm").notNull(),
  niche: text("niche").notNull().default(""),
  standardFee: integer("standard_fee").notNull(),
  maxFee: integer("max_fee").notNull(),
  rowNumber: integer("row_number").notNull(),
}, (t) => [uniqueIndex("run_creators_id_uq").on(t.runId, sql`lower(${t.creatorId})`)]);

export const invitations = pgTable("invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  creatorRef: uuid("creator_ref").notNull().references(() => runCreators.id),
  inviteId: text("invite_id").notNull(),
  replyToken: text("reply_token").notNull().unique(),
  campaign: text("campaign").notNull(),
  product: text("product"),
  deliverables: text("deliverables").notNull(),
  postDeadline: date("post_deadline", { mode: "string" }).notNull(),
  managerEmail: text("manager_email").notNull(),
  rowNumber: integer("row_number").notNull(),
  sortOrder: integer("sort_order").notNull(),
  state: text("state").notNull(),
  finalStatus: text("final_status"),
  finalFee: integer("final_fee"),
  reasonCode: text("reason_code"),
  standardFeeSnapshot: integer("standard_fee_snapshot").notNull(),
  maxFeeSnapshot: integer("max_fee_snapshot").notNull(),
  currentOffer: integer("current_offer").notNull(),
  pendingFee: integer("pending_fee"),
  counterUsed: boolean("counter_used").notNull().default(false),
  clarificationUsed: boolean("clarification_used").notNull().default(false),
  reminderSent: boolean("reminder_sent").notNull().default(false),
  infoAnswers: integer("info_answers").notNull().default(0),
  outboundCount: integer("outbound_count").notNull().default(0),
  engaged: boolean("engaged").notNull().default(false),
  threadSubject: text("thread_subject").notNull(),
  lastOutboundAt: ts("last_outbound_at"),
  reminderSentAt: ts("reminder_sent_at"),
  lastInboundAt: ts("last_inbound_at"),
  nextCheckAt: ts("next_check_at"),
  escalatedAt: ts("escalated_at"),
  escalationItems: jsonb("escalation_items").$type<string[]>(),
  /** The manager's call on an escalation (dashboard feature). Never changes the summary. */
  escalationDecision: text("escalation_decision").$type<"APPROVED" | "DECLINED">(),
  escalationNote: text("escalation_note"),
  escalationDecidedAt: ts("escalation_decided_at"),
  finalizedAt: ts("finalized_at"),
  /** Version at which the invitation became final; only final notices queued by that same decision may still go out. */
  finalVersion: integer("final_version"),
  version: integer("version").notNull().default(0),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [
  uniqueIndex("invitations_invite_uq").on(t.runId, sql`lower(${t.inviteId})`),
  index("invitations_next_check_idx").on(t.nextCheckAt),
  // Defence in depth against overpaying (SPEC §8, §23.1)
  check("final_fee_within_max", sql`${t.finalFee} IS NULL OR ${t.finalFee} <= ${t.maxFeeSnapshot}`),
  check("current_offer_within_max", sql`${t.currentOffer} <= ${t.maxFeeSnapshot}`),
  check("pending_fee_within_max", sql`${t.pendingFee} IS NULL OR ${t.pendingFee} <= ${t.maxFeeSnapshot}`),
  check("confirmed_has_fee", sql`(${t.finalStatus} IS NOT DISTINCT FROM 'CONFIRMED') = (${t.finalFee} IS NOT NULL)`),
]);

export type MessageStatus = "QUEUED" | "SENDING" | "SENT" | "SIMULATED" | "FAILED" | "SUPPRESSED" | "BLOCKED";

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").references(() => runs.id, { onDelete: "cascade" }),
  invitationId: uuid("invitation_id").references(() => invitations.id, { onDelete: "cascade" }),
  invitationVersion: integer("invitation_version"),
  direction: text("direction").notNull().default("OUT"),
  kind: text("kind").notNull(),
  to: text("to").notNull(),
  from: text("from").notNull(),
  replyTo: text("reply_to"),
  subject: text("subject").notNull(),
  textBody: text("text_body").notNull(),
  htmlBody: text("html_body").notNull().default(""),
  feeInBody: integer("fee_in_body"),
  status: text("status").$type<MessageStatus>().notNull().default("QUEUED"),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  providerId: text("provider_id"),
  rfcMessageId: text("rfc_message_id"),
  /** Gmail thread the message went out in (keeps an invitation's emails, replies and bounces together). */
  providerThreadId: text("provider_thread_id"),
  inReplyTo: text("in_reply_to"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  createdAt: created(),
  /** When a dispatcher took the row for sending; a row stuck in SENDING is judged by this, not by createdAt. */
  claimedAt: ts("claimed_at"),
  sentAt: ts("sent_at"),
}, (t) => [index("messages_status_idx").on(t.status, t.createdAt), index("messages_run_idx").on(t.runId), index("messages_rfc_idx").on(t.rfcMessageId), index("messages_thread_idx").on(t.providerThreadId)]);

export const inboundEmails = pgTable("inbound_emails", {
  id: uuid("id").primaryKey().defaultRandom(),
  providerEmailId: text("provider_email_id").unique(),
  rfcMessageId: text("rfc_message_id").unique(),
  source: text("source").$type<"resend" | "simulator" | "gmail">().notNull(),
  fromEmail: text("from_email").notNull(),
  toEmails: jsonb("to_emails").$type<string[]>().notNull().default([]),
  ccEmails: jsonb("cc_emails").$type<string[]>().notNull().default([]),
  subject: text("subject").notNull().default(""),
  textRaw: text("text_raw"),
  htmlRaw: text("html_raw"),
  headers: jsonb("headers").$type<Record<string, string>>().notNull().default({}),
  attachments: jsonb("attachments").$type<{ filename: string; contentType: string }[]>().notNull().default([]),
  receivedAt: ts("received_at").notNull().defaultNow(),
  routedInvitationId: uuid("routed_invitation_id").references(() => invitations.id, { onDelete: "set null" }),
  routedRunId: uuid("routed_run_id").references(() => runs.id, { onDelete: "set null" }),
  routingMethod: text("routing_method"),
  senderMatchesCreator: boolean("sender_matches_creator"),
  strippedText: text("stripped_text"),
  isAutoReply: boolean("is_auto_reply"),
  isBounce: boolean("is_bounce"),
  rulesResult: jsonb("rules_result"),
  llmResult: jsonb("llm_result"),
  mergedResult: jsonb("merged_result"),
  classifierSource: text("classifier_source"),
  outcome: text("outcome"),
  processedAt: ts("processed_at"),
}, (t) => [index("inbound_run_idx").on(t.routedRunId)]);

export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  invitationId: uuid("invitation_id").references(() => invitations.id, { onDelete: "cascade" }),
  at: ts("at").notNull(),
  seq: integer("seq").notNull().default(0),
  type: text("type").notNull(),
  fromState: text("from_state"),
  toState: text("to_state"),
  detail: jsonb("detail"),
  explanation: text("explanation").notNull(),
}, (t) => [index("events_run_idx").on(t.runId, t.at)]);

export const suppressions = pgTable("suppressions", {
  id: uuid("id").primaryKey().defaultRandom(),
  emailNorm: text("email_norm").notNull(),
  runId: uuid("run_id").references(() => runs.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  sourceInboundId: uuid("source_inbound_id"),
  createdAt: created(),
}, (t) => [uniqueIndex("suppressions_uq").on(t.emailNorm, sql`coalesce(${t.runId}, '00000000-0000-0000-0000-000000000000'::uuid)`)]);

export const summaries = pgTable("summaries", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
  managerEmail: text("manager_email").notNull(),
  claimedAt: ts("claimed_at").notNull(),
  sentAt: ts("sent_at"),
  body: text("body"),
  messageId: uuid("message_id"),
}, (t) => [uniqueIndex("summaries_uq").on(t.runId, sql`lower(${t.managerEmail})`)]);

export const uploadAttempts = pgTable("upload_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  fileSha256: text("file_sha256").notNull(),
  filename: text("filename").notNull(),
  receivedAt: ts("received_at").notNull().defaultNow(),
  result: text("result").$type<"ACCEPTED" | "VALIDATION_FAILED" | "DUPLICATE_SUBMIT" | "VALID_DRY_RUN">().notNull(),
  runId: uuid("run_id").references(() => runs.id, { onDelete: "set null" }),
  errors: jsonb("errors").$type<unknown[]>().notNull().default([]),
  warnings: jsonb("warnings").$type<unknown[]>().notNull().default([]),
}, (t) => [index("upload_attempts_received_idx").on(t.receivedAt)]);

/** The Gmail account the app sends from and reads replies in (connected with Google OAuth). One row, id "gmail". */
export const mailAccounts = pgTable("mail_accounts", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  /** AES-256-GCM, key derived from GOOGLE_CLIENT_SECRET; never shown or logged. */
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  accessToken: text("access_token"),
  accessExpiresAt: ts("access_expires_at"),
  scopes: text("scopes").notNull().default(""),
  connectedAt: ts("connected_at").notNull(),
  lastPollAt: ts("last_poll_at"),
  lastError: text("last_error"),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: ts("window_start").notNull(),
  count: integer("count").notNull().default(0),
});

export type Run = typeof runs.$inferSelect;
export type RunCreator = typeof runCreators.$inferSelect;
export type Invitation = typeof invitations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type InboundEmail = typeof inboundEmails.$inferSelect;
export type EventRow = typeof events.$inferSelect;
