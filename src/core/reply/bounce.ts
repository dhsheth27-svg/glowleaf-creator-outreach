// SPEC §10.4 step 1: delivery failure notices. (Resend bounce events are handled by the webhook.)

const SENDER = /^(?:.*<)?\s*(?:mailer-daemon|postmaster|mail-daemon)@/i;
const SUBJECT = /delivery status notification|undeliverable|undelivered mail|mail delivery (?:failed|failure|subsystem)|returned mail|delivery failure|failure notice|could not be delivered/i;

export function isBounce(inbound: { from: string; subject: string; headers: Record<string, string> }): boolean {
  if (SENDER.test(inbound.from ?? "")) return true;
  const ct = Object.entries(inbound.headers ?? {}).find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
  if (/multipart\/report/i.test(ct)) return true;
  return SUBJECT.test(inbound.subject ?? "");
}
