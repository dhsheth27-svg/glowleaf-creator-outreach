CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"invitation_id" uuid,
	"at" timestamp with time zone NOT NULL,
	"seq" integer DEFAULT 0 NOT NULL,
	"type" text NOT NULL,
	"from_state" text,
	"to_state" text,
	"detail" jsonb,
	"explanation" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inbound_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_email_id" text,
	"rfc_message_id" text,
	"source" text NOT NULL,
	"from_email" text NOT NULL,
	"to_emails" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cc_emails" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"text_raw" text,
	"html_raw" text,
	"headers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"routed_invitation_id" uuid,
	"routed_run_id" uuid,
	"routing_method" text,
	"sender_matches_creator" boolean,
	"stripped_text" text,
	"is_auto_reply" boolean,
	"is_bounce" boolean,
	"rules_result" jsonb,
	"llm_result" jsonb,
	"merged_result" jsonb,
	"classifier_source" text,
	"outcome" text,
	"processed_at" timestamp with time zone,
	CONSTRAINT "inbound_emails_provider_email_id_unique" UNIQUE("provider_email_id"),
	CONSTRAINT "inbound_emails_rfc_message_id_unique" UNIQUE("rfc_message_id")
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"creator_ref" uuid NOT NULL,
	"invite_id" text NOT NULL,
	"reply_token" text NOT NULL,
	"campaign" text NOT NULL,
	"product" text,
	"deliverables" text NOT NULL,
	"post_deadline" date NOT NULL,
	"manager_email" text NOT NULL,
	"row_number" integer NOT NULL,
	"sort_order" integer NOT NULL,
	"state" text NOT NULL,
	"final_status" text,
	"final_fee" integer,
	"reason_code" text,
	"standard_fee_snapshot" integer NOT NULL,
	"max_fee_snapshot" integer NOT NULL,
	"current_offer" integer NOT NULL,
	"pending_fee" integer,
	"counter_used" boolean DEFAULT false NOT NULL,
	"clarification_used" boolean DEFAULT false NOT NULL,
	"reminder_sent" boolean DEFAULT false NOT NULL,
	"info_answers" integer DEFAULT 0 NOT NULL,
	"outbound_count" integer DEFAULT 0 NOT NULL,
	"engaged" boolean DEFAULT false NOT NULL,
	"thread_subject" text NOT NULL,
	"last_outbound_at" timestamp with time zone,
	"reminder_sent_at" timestamp with time zone,
	"last_inbound_at" timestamp with time zone,
	"next_check_at" timestamp with time zone,
	"escalated_at" timestamp with time zone,
	"escalation_items" jsonb,
	"finalized_at" timestamp with time zone,
	"final_version" integer,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_reply_token_unique" UNIQUE("reply_token"),
	CONSTRAINT "final_fee_within_max" CHECK ("invitations"."final_fee" IS NULL OR "invitations"."final_fee" <= "invitations"."max_fee_snapshot"),
	CONSTRAINT "current_offer_within_max" CHECK ("invitations"."current_offer" <= "invitations"."max_fee_snapshot"),
	CONSTRAINT "pending_fee_within_max" CHECK ("invitations"."pending_fee" IS NULL OR "invitations"."pending_fee" <= "invitations"."max_fee_snapshot"),
	CONSTRAINT "confirmed_has_fee" CHECK (("invitations"."final_status" IS NOT DISTINCT FROM 'CONFIRMED') = ("invitations"."final_fee" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid,
	"invitation_id" uuid,
	"invitation_version" integer,
	"direction" text DEFAULT 'OUT' NOT NULL,
	"kind" text NOT NULL,
	"to" text NOT NULL,
	"from" text NOT NULL,
	"reply_to" text,
	"subject" text NOT NULL,
	"text_body" text NOT NULL,
	"html_body" text DEFAULT '' NOT NULL,
	"fee_in_body" integer,
	"status" text DEFAULT 'QUEUED' NOT NULL,
	"idempotency_key" text NOT NULL,
	"provider_id" text,
	"rfc_message_id" text,
	"in_reply_to" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "messages_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "run_creators" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"creator_id" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_norm" text NOT NULL,
	"niche" text DEFAULT '' NOT NULL,
	"standard_fee" integer NOT NULL,
	"max_fee" integer NOT NULL,
	"row_number" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" text NOT NULL,
	"filename" text NOT NULL,
	"file_sha256" text NOT NULL,
	"status" text DEFAULT 'RUNNING' NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"hard_deadline_at" timestamp with time zone NOT NULL,
	"clock_offset_seconds" integer DEFAULT 0 NOT NULL,
	"last_tick_at" timestamp with time zone,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"invitation_count" integer NOT NULL,
	"campaigns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "runs_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "summaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"manager_email" text NOT NULL,
	"claimed_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"body" text,
	"message_id" uuid
);
--> statement-breakpoint
CREATE TABLE "suppressions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email_norm" text NOT NULL,
	"run_id" uuid,
	"reason" text NOT NULL,
	"source_inbound_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "upload_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"file_sha256" text NOT NULL,
	"filename" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"result" text NOT NULL,
	"run_id" uuid,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_invitation_id_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."invitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_emails" ADD CONSTRAINT "inbound_emails_routed_invitation_id_invitations_id_fk" FOREIGN KEY ("routed_invitation_id") REFERENCES "public"."invitations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbound_emails" ADD CONSTRAINT "inbound_emails_routed_run_id_runs_id_fk" FOREIGN KEY ("routed_run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_creator_ref_run_creators_id_fk" FOREIGN KEY ("creator_ref") REFERENCES "public"."run_creators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_invitation_id_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."invitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "run_creators" ADD CONSTRAINT "run_creators_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "summaries" ADD CONSTRAINT "summaries_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppressions" ADD CONSTRAINT "suppressions_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upload_attempts" ADD CONSTRAINT "upload_attempts_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "events_run_idx" ON "events" USING btree ("run_id","at");--> statement-breakpoint
CREATE INDEX "inbound_run_idx" ON "inbound_emails" USING btree ("routed_run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_invite_uq" ON "invitations" USING btree ("run_id",lower("invite_id"));--> statement-breakpoint
CREATE INDEX "invitations_next_check_idx" ON "invitations" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "messages_status_idx" ON "messages" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "messages_run_idx" ON "messages" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "messages_rfc_idx" ON "messages" USING btree ("rfc_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "run_creators_id_uq" ON "run_creators" USING btree ("run_id",lower("creator_id"));--> statement-breakpoint
CREATE INDEX "runs_sha_idx" ON "runs" USING btree ("file_sha256","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "summaries_uq" ON "summaries" USING btree ("run_id",lower("manager_email"));--> statement-breakpoint
CREATE UNIQUE INDEX "suppressions_uq" ON "suppressions" USING btree ("email_norm",coalesce("run_id", '00000000-0000-0000-0000-000000000000'::uuid));--> statement-breakpoint
CREATE INDEX "upload_attempts_received_idx" ON "upload_attempts" USING btree ("received_at");