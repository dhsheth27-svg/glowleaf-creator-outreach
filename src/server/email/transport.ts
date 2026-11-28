import { randomUUID } from "node:crypto";
import { env } from "../env";

// SPEC §11.1: one interface, two transports. `console` sends nothing and marks mail SIMULATED.

export type OutgoingEmail = {
  to: string;
  from: string;
  replyTo: string | null;
  subject: string;
  text: string;
  html: string | null;
  idempotencyKey: string;
  headers: Record<string, string>;
};

export type SendResult = { providerId?: string; rfcMessageId?: string; simulated: boolean };

export class SendError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

export interface EmailTransport {
  name: "resend" | "console";
  send(msg: OutgoingEmail): Promise<SendResult>;
}

export const consoleTransport: EmailTransport = {
  name: "console",
  async send(msg) {
    return { providerId: `sim_${randomUUID()}`, rfcMessageId: msg.headers["Message-ID"], simulated: true };
  },
};

/**
 * Reserved test domains (RFC 2606/6761) can never receive mail, and the template uses @example.com.
 * Mail to them is always simulated, so test rosters behave the same with live email switched on.
 */
export function isTestAddress(email: string): boolean {
  const domain = (email.match(/@([^>\s]+)>?\s*$/)?.[1] ?? "").toLowerCase().replace(/\.$/, "");
  return /^(?:example\.(?:com|net|org)|localhost)$/.test(domain) || /\.(?:example|test|invalid|localhost)$/.test(domain) || /(^|\.)example\.(?:com|net|org)$/.test(domain);
}

let override: EmailTransport | null = null;
export function setTransportForTests(t: EmailTransport | null) {
  override = t;
}

export async function getTransport(): Promise<EmailTransport> {
  if (override) return override;
  if (env.EMAIL_TRANSPORT === "resend" && env.RESEND_API_KEY) {
    const { resendTransport } = await import("./resend");
    return resendTransport;
  }
  return consoleTransport;
}
