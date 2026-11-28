import type { EngineConfig } from "@/core/engine/states";
import type { ParseConfig } from "@/core/workbook/validate";
import { env } from "./env";

// Env (SPEC §5) mapped onto the pure modules' config objects.

export const engineConfig = (): EngineConfig => ({
  belowStandardPolicy: env.BELOW_STANDARD_POLICY,
  gstPolicy: env.GST_POLICY,
  postDeclineAcceptPolicy: env.POST_DECLINE_ACCEPT_POLICY,
  engagedSilenceStatus: env.ENGAGED_SILENCE_STATUS,
  maxOutboundPerInvitation: env.MAX_OUTBOUND_PER_INVITATION,
  maxInfoAnswers: env.MAX_INFO_ANSWERS,
  reminderAfterMs: env.REMINDER_AFTER_SECONDS * 1000,
  followupWaitMs: env.FOLLOWUP_WAIT_SECONDS * 1000,
  finalizeAfterReminderMs: env.FINALIZE_AFTER_REMINDER_SECONDS * 1000,
});

export const parseConfig = (): ParseConfig => ({
  maxUploadBytes: env.MAX_UPLOAD_BYTES,
  maxInvitations: env.MAX_INVITATIONS,
  allowPastDeadline: env.ALLOW_PAST_DEADLINE,
  uninvitedCreatorNoEmail: env.UNINVITED_CREATOR_NO_EMAIL,
});

/** Overridable in tests. */
export const settings = {
  get hardFinalizeMs() { return env.HARD_FINALIZE_SECONDS * 1000; },
  get summaryDeadlineMs() { return env.SUMMARY_DEADLINE_SECONDS * 1000; },
  get emailFrom() { return env.EMAIL_FROM; },
  get inboundDomain() { return env.INBOUND_DOMAIN ?? null; },
  get suppressionScope() { return env.SUPPRESSION_SCOPE; },
  get threshold() { return env.CLASSIFIER_CONFIDENCE_THRESHOLD; },
  get sendRatePerSecond() { return env.SEND_RATE_PER_SECOND; },
};
