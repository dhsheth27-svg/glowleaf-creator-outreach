import { env } from "../env";
import { SendError, type EmailTransport } from "./transport";

// Resend sending API (https://resend.com/docs/api-reference/emails/send-email).
// Idempotency-Key makes retries safe. Custom headers (Message-ID, In-Reply-To, References) thread replies.
// shortcut: verified against Resend's public docs at build time; recheck in Phase 6 before going live.
export const resendTransport: EmailTransport = {
  name: "resend",
  async send(msg) {
    let res: Response;
    try {
      res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
          "Idempotency-Key": msg.idempotencyKey.slice(0, 256),
        },
        body: JSON.stringify({
          from: msg.from,
          to: [msg.to],
          subject: msg.subject,
          text: msg.text,
          ...(msg.html ? { html: msg.html } : {}),
          ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
          headers: msg.headers,
        }),
        signal: AbortSignal.timeout(15000),
      });
    } catch (err) {
      throw new SendError(`Network error: ${String(err)}`, true);
    }
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!res.ok) throw new SendError(`Resend ${res.status}: ${body.message ?? body.name ?? "error"}`, res.status === 429 || res.status >= 500);
    return { providerId: body.id, rfcMessageId: msg.headers["Message-ID"], simulated: false };
  },
};
