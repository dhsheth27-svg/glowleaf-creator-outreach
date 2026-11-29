ALTER TABLE "invitations" ADD COLUMN "escalation_decision" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "escalation_note" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "escalation_decided_at" timestamp with time zone;