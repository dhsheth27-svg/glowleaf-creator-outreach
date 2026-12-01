import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { realNow } from "../clock";
import { getDb } from "../db/client";
import { inboundEmails, mailAccounts, messages, runCreators, runs } from "../db/schema";
import { env } from "../env";
import { log } from "../log";
import { SendError, type EmailTransport, type OutgoingEmail } from "./transport";

// Gmail through Google OAuth (DECISIONS B23). The app sends from the connected account and reads the replies in its
// inbox. Endpoints per developers.google.com/identity/protocols/oauth2/web-server and developers.google.com/gmail/api:
//   consent  https://accounts.google.com/o/oauth2/v2/auth        token   https://oauth2.googleapis.com/token
//   send     POST users/me/messages/send {raw, threadId}           read    GET users/me/messages(?q=…) and /{id}
// Threading (Gmail "Sending email" guide): same threadId, matching Subject, and RFC 2822 In-Reply-To/References.
// Privacy: the site has no login, so the poller only ever opens messages in threads the app started or from a creator
// on a recent roster. Nothing else in the inbox is downloaded or stored.

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
export const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"];
const ID = "gmail";

export const gmailConfigured = () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const redirectUri = (origin: string) => `${(env.APP_BASE_URL ?? origin).replace(/\/$/, "")}/api/auth/google/callback`;

// ---------- token encryption ----------
const key = () => createHash("sha256").update(`glowleaf-token:${env.GOOGLE_CLIENT_SECRET ?? ""}`).digest();
export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64url")).join(".");
}
export function open(sealed: string): string {
  const [iv, tag, body] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString("utf8");
}

// ---------- account ----------
export async function gmailAccount() {
  if (!gmailConfigured()) return null;
  const db = await getDb();
  const [row] = await db.select().from(mailAccounts).where(eq(mailAccounts.id, ID));
  // If the allowed address was changed after connecting, the old account is no longer used (reconnect needed).
  if (row && env.GOOGLE_ALLOWED_EMAIL && row.email !== env.GOOGLE_ALLOWED_EMAIL.toLowerCase()) return null;
  return row ?? null;
}

/** "devansh@gmail.com" -> "de•••@gmail.com": the site is public, so pages show the account only partly. */
export const maskEmail = (e: string) => e.replace(/^(.{2})[^@]*/, "$1•••");

/** What /settings and /api/health show (never a token, and the address only masked). */
export async function gmailStatus() {
  try {
    const a = await gmailAccount();
    return { configured: gmailConfigured(), connected: Boolean(a), email: a ? maskEmail(a.email) : null, connectedAt: a?.connectedAt ?? null, lastPollAt: a?.lastPollAt ?? null, lastError: a?.lastError ?? null, allowedEmail: env.GOOGLE_ALLOWED_EMAIL ? maskEmail(env.GOOGLE_ALLOWED_EMAIL) : null };
  } catch {
    return { configured: gmailConfigured(), connected: false, email: null, connectedAt: null, lastPollAt: null, lastError: "Database unavailable", allowedEmail: env.GOOGLE_ALLOWED_EMAIL ? maskEmail(env.GOOGLE_ALLOWED_EMAIL) : null };
  }
}

export function consentUrl(origin: string, state: string): string {
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID ?? "", redirect_uri: redirectUri(origin), response_type: "code",
    scope: ["openid", "email", ...GMAIL_SCOPES].join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
    ...(env.GOOGLE_ALLOWED_EMAIL ? { login_hint: env.GOOGLE_ALLOWED_EMAIL } : {}),
  });
  return `${AUTH_URL}?${q}`;
}

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID ?? "", client_secret: env.GOOGLE_CLIENT_SECRET ?? "", ...params }),
    signal: AbortSignal.timeout(15000),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; refresh_token?: string; scope?: string; error?: string; error_description?: string };
  return { ok: res.ok, status: res.status, json };
}

export type ConnectResult = { ok: true; email: string } | { ok: false; message: string };

/** OAuth callback: swap the code for tokens, check the account and scopes, store the refresh token encrypted. */
export async function connectWithCode(code: string, origin: string): Promise<ConnectResult> {
  const t = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri(origin) });
  if (!t.ok || !t.json.access_token) return { ok: false, message: `Google refused the sign-in (${t.json.error_description ?? t.json.error ?? t.status}). Try again.` };
  const granted = (t.json.scope ?? "").split(" ");
  if (!GMAIL_SCOPES.every((s) => granted.includes(s))) return { ok: false, message: "Please tick both Gmail boxes (send email, and read email) on Google's permission screen." };
  if (!t.json.refresh_token) return { ok: false, message: "Google didn't give long-term access. Remove the app at myaccount.google.com/permissions and connect again." };
  const profile = await fetch(`${API}/profile`, { headers: { Authorization: `Bearer ${t.json.access_token}` }, signal: AbortSignal.timeout(15000) });
  const email = ((await profile.json().catch(() => ({}))) as { emailAddress?: string }).emailAddress?.toLowerCase();
  if (!profile.ok || !email) return { ok: false, message: "Couldn't read the Gmail address of that account." };
  if (env.GOOGLE_ALLOWED_EMAIL && email !== env.GOOGLE_ALLOWED_EMAIL.toLowerCase()) return { ok: false, message: `That Google account isn't the one allowed (${maskEmail(env.GOOGLE_ALLOWED_EMAIL)}). You signed in as ${maskEmail(email)}.` };
  const now = new Date(realNow());
  const row = {
    email, refreshTokenEnc: seal(t.json.refresh_token), accessToken: seal(t.json.access_token),
    accessExpiresAt: new Date(realNow() + (t.json.expires_in ?? 3600) * 1000), scopes: t.json.scope ?? "", connectedAt: now, lastPollAt: null, lastError: null,
  };
  const db = await getDb();
  await db.insert(mailAccounts).values({ id: ID, ...row }).onConflictDoUpdate({ target: mailAccounts.id, set: row });
  log.info("gmail connected", { email });
  return { ok: true, email };
}

/** A valid access token, refreshed when it is about to expire. */
async function accessToken(): Promise<{ token: string; email: string }> {
  const a = await gmailAccount();
  if (!a) throw new SendError("Gmail is not connected", false);
  if (a.accessToken && a.accessExpiresAt && a.accessExpiresAt.getTime() - realNow() > 60_000) return { token: open(a.accessToken), email: a.email };
  const t = await tokenRequest({ refresh_token: open(a.refreshTokenEnc), grant_type: "refresh_token" });
  const db = await getDb();
  if (!t.ok || !t.json.access_token) {
    const message = t.json.error === "invalid_grant" ? "Google access expired or was removed. Reconnect Gmail on the Settings page." : `Token refresh failed (${t.json.error ?? t.status})`;
    await db.update(mailAccounts).set({ lastError: message }).where(eq(mailAccounts.id, ID));
    throw new SendError(message, t.status >= 500 || t.status === 429);
  }
  await db.update(mailAccounts).set({ accessToken: seal(t.json.access_token), accessExpiresAt: new Date(realNow() + (t.json.expires_in ?? 3600) * 1000), lastError: null }).where(eq(mailAccounts.id, ID));
  return { token: t.json.access_token, email: a.email };
}

async function api(path: string, init: RequestInit = {}) {
  const { token } = await accessToken();
  const res = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(20000) });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, json };
}

// ---------- sending ----------
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const wrap = (s: string) => s.replace(/.{1,76}/g, "$&\r\n").trimEnd();
/** RFC 2047 encoded word for non-ASCII headers (₹, Hindi names); plain ASCII stays readable. */
const header = (v: string) => (/^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${b64(v)}?=`);
const clean = (v: string) => v.replace(/[\r\n]+/g, " ").trim();
const displayName = () => clean(env.EMAIL_FROM.match(/^\s*"?([^"<]+?)"?\s*</)?.[1] ?? "Team Glowleaf");

/** The RFC 2822 message Gmail sends: plain text, plus HTML when there is one. */
export function buildMime(msg: OutgoingEmail, fromEmail: string): string {
  const lines = [
    `From: ${header(displayName())} <${fromEmail}>`,
    `To: ${clean(msg.to)}`,
    `Subject: ${header(clean(msg.subject))}`,
    "MIME-Version: 1.0",
    ...Object.entries(msg.headers).filter(([k]) => /^(Message-ID|In-Reply-To|References|X-Glowleaf-Kind|X-Glowleaf-Message)$/i.test(k)).map(([k, v]) => `${k}: ${clean(v)}`),
  ];
  const part = (type: string, body: string) => [`Content-Type: ${type}; charset="UTF-8"`, "Content-Transfer-Encoding: base64", "", wrap(b64(body))].join("\r\n");
  if (!msg.html) return [...lines, part("text/plain", msg.text)].join("\r\n");
  const boundary = `glowleaf_${randomUUID().replace(/-/g, "")}`;
  return [...lines, `Content-Type: multipart/alternative; boundary="${boundary}"`, "", `--${boundary}`, part("text/plain", msg.text), `--${boundary}`, part("text/html", msg.html), `--${boundary}--`, ""].join("\r\n");
}

export const gmailTransport: EmailTransport = {
  name: "gmail",
  async send(msg) {
    let email: string;
    try {
      email = (await accessToken()).email;
    } catch (err) {
      throw err instanceof SendError ? err : new SendError(String(err), true);
    }
    let r: Awaited<ReturnType<typeof api>>;
    try {
      r = await api("/messages/send", { method: "POST", body: JSON.stringify({ raw: Buffer.from(buildMime(msg, email)).toString("base64url"), ...(msg.threadId ? { threadId: msg.threadId } : {}) }) });
    } catch (err) {
      throw new SendError(`Network error: ${String(err)}`, true);
    }
    if (!r.ok) {
      const e = (r.json.error ?? {}) as { message?: string };
      throw new SendError(`Gmail ${r.status}: ${e.message ?? "error"}`, r.status === 429 || r.status >= 500);
    }
    const id = String(r.json.id ?? "");
    // Gmail may assign its own Message-ID; record the real one so replies' In-Reply-To finds this invitation.
    let rfcMessageId = msg.headers["Message-ID"];
    try {
      const meta = await api(`/messages/${id}?format=metadata&metadataHeaders=Message-ID`);
      const h = ((meta.json.payload as { headers?: { name: string; value: string }[] })?.headers ?? []).find((x) => x.name.toLowerCase() === "message-id");
      if (h?.value) rfcMessageId = h.value;
    } catch {
      // Keep ours; thread-id routing still works.
    }
    return { providerId: `gmail:${id}`, threadId: String(r.json.threadId ?? "") || undefined, rfcMessageId, simulated: false };
  },

  /** Gmail has no idempotency key: before a retry, look in Sent for this exact message (our X-Glowleaf-Message tag). */
  async findSent(msg) {
    const tag = msg.headers["X-Glowleaf-Message"];
    if (!tag) return null;
    const list = await api(`/messages?maxResults=20&q=${encodeURIComponent(`in:sent to:${clean(msg.to)} newer_than:2d`)}`);
    for (const c of ((list.json.messages ?? []) as { id: string; threadId: string }[])) {
      const meta = await api(`/messages/${c.id}?format=metadata&metadataHeaders=X-Glowleaf-Message&metadataHeaders=Message-ID`);
      const hs = ((meta.json.payload as Part)?.headers ?? []);
      if (hs.find((h) => h.name.toLowerCase() === "x-glowleaf-message")?.value === tag) {
        return { providerId: `gmail:${c.id}`, threadId: c.threadId, rfcMessageId: hs.find((h) => h.name.toLowerCase() === "message-id")?.value ?? msg.headers["Message-ID"], simulated: false };
      }
    }
    return null;
  },
};

// ---------- reading replies ----------
type Part = { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string; size?: number; attachmentId?: string }; parts?: Part[] };
type GmailMessage = { id: string; threadId: string; payload?: Part; internalDate?: string };

const decode = (data?: string) => (data ? Buffer.from(data, "base64url").toString("utf8") : "");
function walk(p: Part | undefined, out: Part[] = []): Part[] {
  if (!p) return out;
  out.push(p);
  for (const c of p.parts ?? []) walk(c, out);
  return out;
}

/** A Gmail API message as the shape the reply pipeline reads. */
export function parseGmailMessage(m: GmailMessage) {
  const headers: Record<string, string> = {};
  for (const h of m.payload?.headers ?? []) headers[h.name] = h.value;
  const get = (n: string) => Object.entries(headers).find(([k]) => k.toLowerCase() === n)?.[1] ?? "";
  const parts = walk(m.payload);
  const text = parts.find((p) => p.mimeType === "text/plain" && !p.filename)?.body?.data;
  const html = parts.find((p) => p.mimeType === "text/html" && !p.filename)?.body?.data;
  const list = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);
  return {
    providerEmailId: `gmail:${m.id}`,
    rfcMessageId: get("message-id") || null,
    from: get("from"), to: list(get("to")), cc: list(get("cc")), subject: get("subject"),
    text: decode(text), html: html ? decode(html) : null,
    headers: { ...headers, "X-Gmail-Thread-Id": m.threadId },
    attachments: parts.filter((p) => p.filename).map((p) => ({ filename: p.filename!, contentType: p.mimeType ?? "application/octet-stream" })),
  };
}

const addr = (s: string) => (s.match(/<([^>]+)>/)?.[1] ?? s).trim().toLowerCase();
const POLL_EVERY_MS = 20_000;

/**
 * Reads new replies from the connected inbox and hands each to the reply pipeline. Throttled through the database
 * (every 20 s across all instances). Only messages in threads the app started, or from a creator on a roster from the
 * last 3 days, are opened; everything else is skipped without being downloaded.
 */
export async function pollGmail(opts: { force?: boolean } = {}): Promise<{ checked: number; processed: number } | null> {
  const a = await gmailAccount().catch(() => null);
  if (!a) return null;
  if (!opts.force && a.lastPollAt && realNow() - a.lastPollAt.getTime() < POLL_EVERY_MS) return null;
  const db = await getDb();
  await db.update(mailAccounts).set({ lastPollAt: new Date(realNow()) }).where(eq(mailAccounts.id, ID));

  const since = Math.max(a.connectedAt.getTime() - 60_000, realNow() - 3 * 86_400_000);
  let list: Awaited<ReturnType<typeof api>>;
  try {
    list = await api(`/messages?maxResults=50&q=${encodeURIComponent(`in:inbox -from:me after:${Math.floor(since / 1000)}`)}`);
  } catch (err) {
    log.warn("gmail poll failed", { err: String(err).slice(0, 200) });
    return null;
  }
  if (!list.ok) {
    await db.update(mailAccounts).set({ lastError: `Reading the inbox failed (${list.status})` }).where(eq(mailAccounts.id, ID));
    return null;
  }
  // shortcut: first page (50 newest) per poll; polling every 20 s keeps up with any realistic reply volume.
  const found = ((list.json.messages ?? []) as { id: string; threadId: string }[]);
  if (!found.length) return { checked: 0, processed: 0 };

  const seen = new Set((await db.select({ id: inboundEmails.providerEmailId }).from(inboundEmails)
    .where(inArray(inboundEmails.providerEmailId, found.map((m) => `gmail:${m.id}`)))).map((r) => r.id));
  const fresh = found.filter((m) => !seen.has(`gmail:${m.id}`));
  if (!fresh.length) return { checked: found.length, processed: 0 };

  const ourThreads = new Set((await db.select({ t: messages.providerThreadId }).from(messages)
    .where(and(isNotNull(messages.providerThreadId), inArray(messages.providerThreadId, fresh.map((m) => m.threadId))))).map((r) => r.t));
  const creatorEmails = new Set((await db.select({ e: runCreators.emailNorm }).from(runCreators).innerJoin(runs, eq(runs.id, runCreators.runId))
    .where(gte(runs.startedAt, new Date(realNow() - 3 * 86_400_000)))).map((r) => r.e));

  const { processInbound } = await import("../runs/processInbound");
  let processed = 0;
  for (const m of fresh.reverse()) { // oldest first, so a conversation is read in order
    try {
      let relevant = ourThreads.has(m.threadId);
      if (!relevant) {
        const meta = await api(`/messages/${m.id}?format=metadata&metadataHeaders=From`);
        const from = ((meta.json.payload as Part)?.headers ?? []).find((h) => h.name.toLowerCase() === "from")?.value ?? "";
        relevant = creatorEmails.has(addr(from));
      }
      if (!relevant) continue; // not ours: never downloaded or stored
      const full = await api(`/messages/${m.id}?format=full`);
      if (!full.ok) continue;
      await processInbound({ source: "gmail", ...parseGmailMessage(full.json as unknown as GmailMessage) });
      processed++;
    } catch (err) {
      log.warn("gmail message failed", { id: m.id, err: String(err).slice(0, 200) });
    }
  }
  return { checked: found.length, processed };
}
