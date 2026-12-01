import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
  process.env.GOOGLE_ALLOWED_EMAIL = "devansh.test@gmail.com";
  process.env.EMAIL_TRANSPORT = "auto"; // the other suites pin "console"
});

import { eq } from "drizzle-orm";
import type { DB } from "@/server/db/client";
import { inboundEmails, invitations, mailAccounts, messages } from "@/server/db/schema";
import { buildMime, connectWithCode, gmailStatus, parseGmailMessage, pollGmail } from "@/server/email/gmail";
import { dispatchOutbox } from "@/server/email/outbox";
import { setTransportForTests, type EmailTransport } from "@/server/email/transport";
import { createRun } from "@/server/runs/createRun";
import { runToCompletion } from "@/server/runs/simulate";
import { tickRun } from "@/server/scheduler/tick";
import { freshDb, roster } from "./helpers";

// A fake Google: OAuth token endpoint, Gmail profile, send, list and get — shaped like the real API responses.
type Sent = { id: string; threadId: string; raw: string; mime: string };
let sent: Sent[];
let inbox: { id: string; threadId: string; from: string; subject: string; text: string; inReplyTo?: string }[];
let fullFetches: string[];
let tokenGrant: "ok" | "missing_scope" | "invalid_grant";
let lastInboxQuery = "";
let sentSearchFails = false;
let n: number;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const b64url = (s: string) => Buffer.from(s, "utf8").toString("base64url");

function fakeGoogle(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  const method = init?.method ?? "GET";
  if (url.href.startsWith("https://oauth2.googleapis.com/token")) {
    const p = new URLSearchParams(String(init?.body));
    if (p.get("grant_type") === "refresh_token") {
      return Promise.resolve(tokenGrant === "invalid_grant" ? json({ error: "invalid_grant" }, 400) : json({ access_token: `at-${++n}`, expires_in: 3600 }));
    }
    const scope = tokenGrant === "missing_scope" ? "openid email https://www.googleapis.com/auth/gmail.send" : "openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly";
    return Promise.resolve(json({ access_token: "at-0", expires_in: 3600, refresh_token: "rt-very-secret", scope }));
  }
  const path = url.pathname.replace("/gmail/v1/users/me", "");
  if (path === "/profile") return Promise.resolve(json({ emailAddress: url.searchParams.get("as") ?? "devansh.test@gmail.com" }));
  if (path === "/messages/send" && method === "POST") {
    const body = JSON.parse(String(init?.body)) as { raw: string; threadId?: string };
    const id = `s${++n}`;
    const s = { id, threadId: body.threadId ?? `t${n}`, raw: body.raw, mime: Buffer.from(body.raw, "base64url").toString("utf8") };
    sent.push(s);
    return Promise.resolve(json({ id, threadId: s.threadId, labelIds: ["SENT"] }));
  }
  const q = url.searchParams.get("q") ?? "";
  if (path === "/messages" && method === "GET" && q.includes("in:sent") && sentSearchFails) return Promise.resolve(json({ error: { message: "backend" } }, 503));
  if (path === "/messages" && method === "GET" && q.includes("in:inbox")) lastInboxQuery = q;
  if (path === "/messages" && method === "GET" && q.includes("in:sent")) {
    const to = q.match(/to:(\S+)/)?.[1] ?? "";
    return Promise.resolve(json({ messages: sent.filter((s) => s.mime.includes(`To: ${to}`)).map(({ id, threadId }) => ({ id, threadId })) }));
  }
  if (path === "/messages" && method === "GET") return Promise.resolve(json({ messages: [...inbox].reverse().map(({ id, threadId }) => ({ id, threadId })), resultSizeEstimate: inbox.length }));
  const m = path.match(/^\/messages\/([^/]+)$/);
  if (m) {
    const s = sent.find((x) => x.id === m[1]);
    if (s) {
      const tag = s.mime.match(/^X-Glowleaf-Message: (.+)$/m)?.[1]?.trim();
      return Promise.resolve(json({ id: s.id, threadId: s.threadId, payload: { headers: [{ name: "Message-ID", value: `<gmail-${s.id}@mail.gmail.com>` }, ...(tag ? [{ name: "X-Glowleaf-Message", value: tag }] : [])] } }));
    }
    const r = inbox.find((x) => x.id === m[1]);
    if (!r) return Promise.resolve(json({ error: { message: "Not found" } }, 404));
    const headers = [{ name: "From", value: r.from }, { name: "To", value: "devansh.test@gmail.com" }, { name: "Subject", value: r.subject }, { name: "Message-ID", value: `<${r.id}@mail.example>` },
      ...(r.inReplyTo ? [{ name: "In-Reply-To", value: r.inReplyTo }] : [])];
    if (url.searchParams.get("format") === "full") {
      fullFetches.push(r.id);
      return Promise.resolve(json({ id: r.id, threadId: r.threadId, payload: { mimeType: "multipart/alternative", headers, parts: [
        { mimeType: "text/plain", body: { data: b64url(r.text) } }, { mimeType: "text/html", body: { data: b64url(`<p>${r.text}</p>`) } }] } }));
    }
    return Promise.resolve(json({ id: r.id, threadId: r.threadId, payload: { headers: headers.filter((h) => h.name === "From" || h.name === "Subject") } }));
  }
  return Promise.resolve(json({ error: { message: `unexpected ${method} ${url.href}` } }, 500));
}

let db: DB;
beforeEach(async () => {
  db = await freshDb();
  setTransportForTests(null); // EMAIL_TRANSPORT=auto: Gmail once connected
  sent = []; inbox = []; fullFetches = []; tokenGrant = "ok"; n = 0; lastInboxQuery = ""; sentSearchFails = false;
  vi.stubGlobal("fetch", vi.fn(fakeGoogle));
});
afterEach(() => vi.unstubAllGlobals());

const connect = async () => {
  const r = await connectWithCode("code-123", "https://glowleaf.test");
  expect(r).toEqual({ ok: true, email: "devansh.test@gmail.com" });
};
const start = async (emails: string[], manager?: string) => {
  const r = await createRun(roster(emails.length, { email: (i) => emails[i - 1], ...(manager ? { manager: () => manager } : {}) }), "real.xlsx");
  if (r.kind !== "created") throw new Error(JSON.stringify(r.body).slice(0, 300));
  await tickRun(r.runId);
  return r.runId;
};
const reply = (k: number, from: string, text: string) => {
  const invite = sent.filter((s) => s.mime.includes(`To: ${from.match(/<([^>]+)>/)?.[1] ?? from}`))[0];
  inbox.push({ id: `r${inbox.length + 1}`, threadId: invite.threadId, from, subject: `Re: [INV-00${k}] Glowleaf x Creator ${k} - Glow Serum Launch`, text, inReplyTo: `<gmail-${invite.id}@mail.gmail.com>` });
};

describe("connecting Gmail with OAuth", () => {
  it("stores the account with the refresh token encrypted, and shows it only masked", async () => {
    await connect();
    const [row] = await db.select().from(mailAccounts);
    expect(row.email).toBe("devansh.test@gmail.com");
    expect(row.refreshTokenEnc).not.toContain("rt-very-secret");
    expect(JSON.stringify(row)).not.toContain("rt-very-secret");
    expect(await gmailStatus()).toMatchObject({ connected: true, email: "de•••@gmail.com" });
  });

  it("stops using a connected account once GOOGLE_ALLOWED_EMAIL points elsewhere (email goes back to simulated)", async () => {
    await connect();
    await db.update(mailAccounts).set({ email: "old.school@pg27.example.edu" });
    expect(await gmailStatus()).toMatchObject({ connected: false });
    await start(["riya.kapoor@gmail.com"]);
    expect(sent).toEqual([]);
    const [invite] = await db.select().from(messages).where(eq(messages.kind, "INVITE"));
    expect(invite.status).toBe("SIMULATED");
  });

  it("refuses a different Google account and missing Gmail permissions", async () => {
    vi.stubGlobal("fetch", vi.fn((u: RequestInfo | URL, i?: RequestInit) => fakeGoogle(String(u).includes("/profile") ? `${u}?as=someone.else@gmail.com` : u, i)));
    expect(await connectWithCode("c", "https://glowleaf.test")).toMatchObject({ ok: false, message: expect.stringContaining("isn't the one allowed") });
    vi.stubGlobal("fetch", vi.fn(fakeGoogle));
    tokenGrant = "missing_scope";
    expect(await connectWithCode("c", "https://glowleaf.test")).toMatchObject({ ok: false, message: expect.stringContaining("tick both Gmail boxes") });
    expect(await db.select().from(mailAccounts)).toEqual([]);
  });
});

describe("real email through Gmail", () => {
  it("invite from the connected account → creator replies in the thread → reply evaluated → answer in the same thread → summary to the manager", async () => {
    await connect();
    const runId = await start(["riya.kapoor@gmail.com"]);
    expect(sent).toHaveLength(1);
    expect(sent[0].mime).toMatch(/^From: Glowleaf Partnerships <devansh\.test@gmail\.com>/m);
    expect(sent[0].mime).toContain("To: riya.kapoor@gmail.com");
    expect(sent[0].mime).toContain("Subject: [INV-001] Glowleaf x Creator 1 - Glow Serum Launch");
    const [invite] = await db.select().from(messages).where(eq(messages.kind, "INVITE"));
    expect(invite).toMatchObject({ status: "SENT", providerThreadId: sent[0].threadId, rfcMessageId: `<gmail-${sent[0].id}@mail.gmail.com>` });

    reply(1, "Riya Kapoor <riya.kapoor@gmail.com>", "Hey! I usually charge 12k for this. Happy to do it at that.");
    expect(await pollGmail({ force: true })).toMatchObject({ processed: 1 });
    const [inv] = await db.select().from(invitations).where(eq(invitations.runId, runId));
    expect([inv.finalStatus, inv.finalFee]).toEqual(["CONFIRMED", 12000]);
    const [inbound] = await db.select().from(inboundEmails);
    expect(inbound).toMatchObject({ source: "gmail", routingMethod: "gmail_thread", senderMatchesCreator: true });

    const confirm = sent.find((s) => s.mime.includes("X-Glowleaf-Kind: CONFIRM"))!;
    expect(confirm.threadId).toBe(sent[0].threadId); // same conversation for the creator
    expect(confirm.mime).toContain("In-Reply-To: <r1@mail.example>"); // answers the creator's own reply
    const summary = sent.find((s) => s.mime.includes("Subject: Creator outreach summary"))!;
    expect(summary).toBeUndefined(); // the roster's manager is @example.com: simulated, never sent through Gmail
    const [sum] = await db.select().from(messages).where(eq(messages.kind, "SUMMARY"));
    expect(sum).toMatchObject({ status: "SIMULATED", to: "manager@example.com", textBody: "INV-001 | CONFIRMED | 12000" });

    // Polling again never processes the same reply twice.
    expect(await pollGmail({ force: true })).toMatchObject({ processed: 0 });
    expect(await db.select().from(inboundEmails)).toHaveLength(1);
  });

  it("never downloads or stores unrelated email in the inbox (the site is public)", async () => {
    await connect();
    await start(["riya.kapoor@gmail.com"]);
    inbox.push({ id: "x1", threadId: "other-thread", from: "Bank <alerts@bank.example>", subject: "Your statement", text: "private" });
    inbox.push({ id: "x2", threadId: "another", from: "friend@gmail.com", subject: "dinner?", text: "private too" });
    expect(await pollGmail({ force: true })).toMatchObject({ processed: 0 });
    expect(fullFetches).toEqual([]);
    expect(await db.select().from(inboundEmails)).toEqual([]);
  });

  it("a creator who writes a fresh email (new thread) is still matched by sender and subject", async () => {
    await connect();
    const runId = await start(["arjun@gmail.com"]);
    inbox.push({ id: "n1", threadId: "brand-new", from: "arjun@gmail.com", subject: "About [INV-001]", text: "Please stop emailing me." });
    await pollGmail({ force: true });
    const [inv] = await db.select().from(invitations).where(eq(invitations.runId, runId));
    expect(inv.reasonCode).toBe("DECLINED_OPT_OUT");
  });

  it("Gmail's bounce notice in the thread marks the invitation as no response", async () => {
    await connect();
    const runId = await start(["typo@gmial.com"]);
    inbox.push({ id: "b1", threadId: sent[0].threadId, from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject: "Delivery Status Notification (Failure)", text: "Address not found" });
    await pollGmail({ force: true });
    const [inv] = await db.select().from(invitations).where(eq(invitations.runId, runId));
    expect(inv.reasonCode).toBe("NO_RESPONSE_BOUNCED");
  });

  it("test addresses stay simulated even with Gmail connected; a full run completes", async () => {
    await connect();
    const runId = await start(["creator1@example.com"]);
    await runToCompletion(runId);
    expect(sent).toEqual([]);
    expect((await db.select().from(messages)).every((m) => m.status === "SIMULATED")).toBe(true);
  });

  it("a revoked Google access is reported on Settings instead of failing silently", async () => {
    await connect();
    await db.update(mailAccounts).set({ accessExpiresAt: new Date(0) });
    tokenGrant = "invalid_grant";
    await start(["riya.kapoor@gmail.com"]);
    expect((await gmailStatus()).lastError).toMatch(/Reconnect Gmail/);
    const [invite] = await db.select().from(messages).where(eq(messages.kind, "INVITE"));
    expect(invite.status).toBe("FAILED");
  });
});

describe("message format", () => {
  it("builds a standard email: encoded non-ASCII subject, text + HTML parts, threading headers", () => {
    const mime = buildMime({ to: "a@b.com", from: "x", replyTo: null, subject: "[INV-1] Glowleaf x रिया", text: "Fee: ₹12,000", html: "<p>₹12,000</p>", idempotencyKey: "k",
      headers: { "Message-ID": "<m@x>", "In-Reply-To": "<p@x>", References: "<p@x>", "Bcc": "evil@x.com" } }, "me@gmail.com");
    expect(mime).toMatch(/^Subject: =\?UTF-8\?B\?/m);
    expect(mime).toContain("In-Reply-To: <p@x>");
    expect(mime).not.toContain("Bcc");
    expect(mime).toContain('Content-Type: multipart/alternative; boundary="glowleaf_');
    expect(Buffer.from(mime.split("Content-Type: text/plain; charset=\"UTF-8\"\r\nContent-Transfer-Encoding: base64\r\n\r\n")[1].split("\r\n--")[0].replace(/\r\n/g, ""), "base64").toString()).toBe("Fee: ₹12,000");
  });

  it("reads a Gmail API message into the reply pipeline's shape", () => {
    const p = parseGmailMessage({ id: "1", threadId: "t", payload: { headers: [{ name: "From", value: "R <r@x.com>" }, { name: "Subject", value: "Re: [INV-1] x" }, { name: "Cc", value: "a@x.com, b@x.com" }],
      parts: [{ mimeType: "text/plain", body: { data: b64url("yes 12k") } }, { mimeType: "application/pdf", filename: "rate.pdf", body: { attachmentId: "a" } }] } });
    expect(p).toMatchObject({ providerEmailId: "gmail:1", from: "R <r@x.com>", cc: ["a@x.com", "b@x.com"], text: "yes 12k", attachments: [{ filename: "rate.pdf" }], headers: { "X-Gmail-Thread-Id": "t" } });
  });
});

describe("never the same email twice", () => {
  const stuck = async (claimedAt: Date) => db.update(messages).set({ status: "SENDING", claimedAt }).where(eq(messages.kind, "INVITE"));
  const longAgo = new Date(Date.UTC(2026, 10, 29, 4, 0)); // well before the test clock's "now"

  it("a send that went out before the function died is found in Sent and not sent again", async () => {
    await connect();
    await start(["riya.kapoor@gmail.com"]);
    expect(sent).toHaveLength(1);
    await stuck(longAgo);
    await dispatchOutbox();
    expect(sent).toHaveLength(1);
    const [invite] = await db.select().from(messages).where(eq(messages.kind, "INVITE"));
    expect(invite).toMatchObject({ status: "SENT", providerThreadId: sent[0].threadId });
  });

  it("a send that never reached Gmail is retried, exactly once", async () => {
    await connect();
    await start(["riya.kapoor@gmail.com"]);
    sent.length = 0; // nothing in the Sent folder: the first attempt died before Gmail had it
    await stuck(longAgo);
    await dispatchOutbox();
    await dispatchOutbox();
    expect(sent).toHaveLength(1);
  });

  it("a message being sent right now is not mistaken for stuck just because it was queued long ago", async () => {
    await connect();
    await start(["riya.kapoor@gmail.com"]);
    await db.update(messages).set({ status: "SENDING", createdAt: longAgo, claimedAt: new Date(Date.UTC(2030, 0, 1)) }).where(eq(messages.kind, "INVITE"));
    await dispatchOutbox();
    expect(sent).toHaveLength(1);
    const [invite] = await db.select().from(messages).where(eq(messages.kind, "INVITE"));
    expect(invite.status).toBe("SENDING");
  });

  it("a slow provider: sending stops on time and the rest waits QUEUED (never stuck in SENDING) for the next tick", async () => {
    let fakeNow = Date.now();
    const spy = vi.spyOn(Date, "now").mockImplementation(() => fakeNow);
    try {
      const slow: EmailTransport = { name: "resend", async send() { fakeNow += 6_000; return { providerId: `p${fakeNow}`, simulated: false }; } };
      const r = await createRun(roster(20, { email: (i) => `c${i}@gmail.com` }), "big.xlsx");
      if (r.kind !== "created") throw new Error("upload");
      setTransportForTests(slow);
      await dispatchOutbox();
      const rows = await db.select().from(messages).where(eq(messages.kind, "INVITE"));
      const count = (s: string) => rows.filter((m) => m.status === s).length;
      expect(count("SENDING")).toBe(0);
      expect(count("SENT")).toBeGreaterThan(0);
      expect(count("SENT")).toBeLessThan(20);
      expect(count("QUEUED")).toBe(20 - count("SENT"));
      for (let k = 0; k < 5; k++) await dispatchOutbox();
      expect((await db.select().from(messages).where(eq(messages.kind, "INVITE"))).every((m) => m.status === "SENT")).toBe(true);
    } finally {
      spy.mockRestore();
    }
  }, 60_000);
});

describe("speed with Gmail connected", () => {
  it("a big roster of test addresses (example.com) is simulated instantly, not paced like real mail", async () => {
    await connect();
    const t0 = Date.now();
    const r = await createRun(roster(120), "big-test.xlsx");
    if (r.kind !== "created") throw new Error("upload");
    await dispatchOutbox({ limit: 200 });
    const rows = await db.select().from(messages).where(eq(messages.kind, "INVITE"));
    expect(rows.filter((m) => m.status === "SIMULATED")).toHaveLength(120);
    expect(sent).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(20_000); // 120 x 0.5 s pacing would be 60 s
  }, 60_000);
});

describe("independent review findings (inbox privacy and robustness)", () => {
  it("a roster can't be used to read other mail: a Google verification code from a 'creator' sender is never downloaded", async () => {
    await connect();
    await start(["no-reply@accounts.google.com"]);
    inbox.push({ id: "v1", threadId: "google-own-thread", from: "Google <no-reply@accounts.google.com>", subject: "Your Google verification code", text: "482913" });
    expect(await pollGmail({ force: true })).toMatchObject({ processed: 0 });
    expect(fullFetches).toEqual([]);
    expect(await db.select().from(inboundEmails)).toEqual([]);
  });

  it("replies are read even if they arrived while Gmail was disconnected (look-back isn't 'since connected')", async () => {
    await connect();
    await pollGmail({ force: true });
    const after = Number(lastInboxQuery.match(/after:(\d+)/)?.[1]) * 1000;
    const [acct] = await db.select().from(mailAccounts);
    expect(after).toBeLessThan(acct.connectedAt.getTime() - 2 * 86_400_000);
  });

  it("a reply whose processing died half-way is processed on a later poll", async () => {
    await connect();
    const runId = await start(["riya.kapoor@gmail.com"]);
    reply(1, "riya.kapoor@gmail.com", "Yes, count me in!");
    await db.insert(inboundEmails).values({ providerEmailId: "gmail:r1", source: "gmail", fromEmail: "riya.kapoor@gmail.com", receivedAt: new Date(Date.UTC(2026, 10, 29, 4, 0)) });
    await pollGmail({ force: true });
    const [inv] = await db.select().from(invitations).where(eq(invitations.runId, runId));
    expect(inv.finalStatus).toBe("CONFIRMED");
    expect(await db.select().from(inboundEmails)).toHaveLength(1);
  });

  it("the manager's reply to an ESCALATION email is not read as the creator's reply", async () => {
    await connect();
    const runId = await start(["riya.kapoor@gmail.com"], "boss@gmail.com");
    reply(1, "riya.kapoor@gmail.com", "Would you need category exclusivity?");
    await pollGmail({ force: true });
    const esc = sent.find((s) => s.mime.includes("Subject: ESCALATION [INV-001]"))!;
    expect(esc).toBeDefined();
    inbox.push({ id: "m1", threadId: esc.threadId, from: "boss@gmail.com", subject: "Re: ESCALATION [INV-001]", text: "private: offer 15k max" });
    await pollGmail({ force: true });
    expect(fullFetches).not.toContain("m1");
    const rows = await db.select().from(inboundEmails);
    expect(rows.map((r) => r.providerEmailId)).toEqual(["gmail:r1"]);
    const [inv] = await db.select().from(invitations).where(eq(invitations.runId, runId));
    expect(inv.finalStatus).toBe("ESCALATED");
  });

  it("if Gmail errors while checking Sent before a retry, the email is not sent again blind", async () => {
    await connect();
    await start(["riya.kapoor@gmail.com"]);
    await db.update(messages).set({ status: "SENDING", claimedAt: new Date(Date.UTC(2026, 10, 29, 4, 0)) }).where(eq(messages.kind, "INVITE"));
    sentSearchFails = true;
    await dispatchOutbox();
    expect(sent).toHaveLength(1);
    const [invite] = await db.select().from(messages).where(eq(messages.kind, "INVITE"));
    expect(invite.status).toBe("QUEUED");
  });

  it("reads replies written in other text encodings (ISO-8859-1) correctly", () => {
    const p = parseGmailMessage({ id: "1", threadId: "t", payload: { mimeType: "text/plain", headers: [{ name: "Content-Type", value: 'text/plain; charset="ISO-8859-1"' }],
      body: { data: Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0x31, 0x32, 0x6b]).toString("base64url") } } });
    expect(p.text).toBe("café 12k");
  });
});

