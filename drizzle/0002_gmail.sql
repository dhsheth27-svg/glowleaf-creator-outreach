CREATE TABLE "mail_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"refresh_token_enc" text NOT NULL,
	"access_token" text,
	"access_expires_at" timestamp with time zone,
	"scopes" text DEFAULT '' NOT NULL,
	"connected_at" timestamp with time zone NOT NULL,
	"last_poll_at" timestamp with time zone,
	"last_error" text
);
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "provider_thread_id" text;--> statement-breakpoint
CREATE INDEX "messages_thread_idx" ON "messages" USING btree ("provider_thread_id");