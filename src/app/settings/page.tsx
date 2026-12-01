import { Card, SectionHead, btn, fmtTime } from "@/components/ui";
import { gmailStatus } from "@/server/email/gmail";
import { env } from "@/server/env";
import { heartbeatSoon } from "@/server/scheduler/tick";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings · Glowleaf Outreach" };

const NOTICE: Record<string, { tone: "good" | "bad"; text: string }> = {
  connected: { tone: "good", text: "Gmail connected. Invitations now go out from this account, and replies are read automatically." },
  not_configured: { tone: "bad", text: "Google sign-in isn't set up on the server yet (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are missing)." },
  no_allowed_email: { tone: "bad", text: "Set GOOGLE_ALLOWED_EMAIL on the server to the Gmail address that may be connected, then try again." },
};

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  heartbeatSoon();
  const q = await searchParams;
  const flag = typeof q.gmail === "string" ? q.gmail : null;
  const notice = flag === "error" ? { tone: "bad" as const, text: typeof q.message === "string" ? q.message.slice(0, 300) : "Connecting Gmail failed." } : flag ? NOTICE[flag] : null;
  const g = await gmailStatus();
  const mode = env.EMAIL_TRANSPORT;
  const live = g.connected && (mode === "auto" || mode === "gmail");

  return (
    <div className="space-y-8">
      <SectionHead eyebrow="Settings" title={<>Email, <span className="text-muted">sent from your own Gmail</span></>} />
      {notice && (
        <p role="status" className={`rounded-2xl border px-4 py-3 text-sm ${notice.tone === "good" ? "border-[var(--st-confirmed)] text-[var(--st-confirmed)]" : "border-[var(--st-declined)] text-[var(--st-declined)]"}`}>{notice.text}</p>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_1fr]">
        <Card title="Gmail connection" hover={false}>
          <div className="flex flex-wrap items-center gap-3">
            <span className="relative flex h-3 w-3">
              <span className="relative inline-flex h-3 w-3 rounded-full" style={{ background: live ? "var(--st-confirmed)" : "var(--st-noresponse)" }} />
            </span>
            <span className="text-lg font-medium">{live ? `Live: sending as ${g.email}` : g.connected ? `Connected as ${g.email} (email mode is "${mode}")` : "Not connected: email is simulated"}</span>
          </div>
          <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-muted">Sends</dt><dd>{live ? "Every invitation, reminder, reply and summary, from your Gmail" : "Nothing real; every email is simulated and shown on the run page"}</dd>
            <dt className="text-muted">Reads</dt><dd>{live ? "Replies in your inbox from roster creators, about every minute (every ~20 seconds while the site is open)" : "Replies typed into the simulator on each run page"}</dd>
            <dt className="text-muted">Never</dt><dd>Opens any other email in your inbox. Test addresses (example.com) are always simulated.</dd>
            {g.connected && <><dt className="text-muted">Connected</dt><dd>{fmtTime(g.connectedAt?.toISOString())}</dd></>}
            {g.connected && <><dt className="text-muted">Inbox last checked</dt><dd>{g.lastPollAt ? fmtTime(g.lastPollAt.toISOString()) : "Not yet"}</dd></>}
            {g.lastError && <><dt className="text-muted">Problem</dt><dd className="text-[var(--st-declined)]">{g.lastError}</dd></>}
          </dl>
          <div className="mt-6 flex flex-wrap gap-3">
            {g.configured ? (
              <a className={btn.primary} href="/api/auth/google">{g.connected ? "Reconnect Gmail" : "Connect Gmail"}</a>
            ) : (
              <span className="text-sm text-muted">Google sign-in isn&apos;t set up on the server yet.</span>
            )}
          </div>
          {g.allowedEmail && <p className="mt-3 text-xs text-muted">Only {g.allowedEmail} can be connected.</p>}
        </Card>
        <Card title="How it works" hover={false}>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted">
            <li>Connect Gmail once. Google asks you to allow sending and reading email.</li>
            <li>Upload a roster. Each creator gets the invitation from your address, subject starting with the invite ID.</li>
            <li>Creators simply hit reply. The app reads each reply, decides in plain code, and answers in the same thread.</li>
            <li>Escalations and the summary go to the manager email in the roster.</li>
          </ol>
          <p className="mt-4 text-xs text-muted">To stop the app using your Gmail, remove it at myaccount.google.com/permissions.</p>
        </Card>
      </div>
    </div>
  );
}
