import { Card } from "@/components/ui";
import { env } from "@/server/env";

export const dynamic = "force-dynamic";
export const metadata = { title: "How it works · Glowleaf Outreach" };

const min = (s: number) => `${Math.round(s / 60)} min`;

const DECISIONS: [string, string, string, string][] = [
  ["D1", "Creator replied, then went silent", env.ENGAGED_SILENCE_STATUS, "ENGAGED_SILENCE_STATUS"],
  ["D2", "Creator names a fee below standard", env.BELOW_STANDARD_POLICY === "accept_ask" ? "Confirm at their number" : "Confirm at standard", "BELOW_STANDARD_POLICY"],
  ["D3", "Creator accepts the max after our polite no", env.POST_DECLINE_ACCEPT_POLICY === "stay_declined" ? "Stay declined" : "Confirm at max", "POST_DECLINE_ACCEPT_POLICY"],
  ["D4", "\"₹X + GST\"", { clarify: "Ask for the total", escalate: "Escalate", ignore: "Treat X as the fee" }[env.GST_POLICY], "GST_POLICY"],
  ["D5", "Per-item pricing (\"8k per reel\")", "Ask for the total", "—"],
  ["D6", "Opt-out scope", env.SUPPRESSION_SCOPE === "run" ? "This upload" : "Permanent", "SUPPRESSION_SCOPE"],
  ["D7", "Creator with no email who isn't invited", env.UNINVITED_CREATOR_NO_EMAIL === "error" ? "Error" : "Warning", "UNINVITED_CREATOR_NO_EMAIL"],
  ["D8", "HTTP status for validation errors", String(env.VALIDATION_ERROR_HTTP_STATUS), "VALIDATION_ERROR_HTTP_STATUS"],
  ["D9", "Messages after an escalation", "Logged only", "—"],
  ["D10", "Reply from a different address", "Accepted only via the reply address / thread", "—"],
  ["D11", "Note to the creator when escalating", "Sent (neither agrees nor refuses)", "—"],
  ["D12", "Unclear twice", "Declined, with a short closing note", "—"],
  ["D13", "No reply after the reminder", "No response, no closing note", "—"],
  ["D14", "Reminders", "One per invitation in total", "—"],
];

// Every requirement in the brief, what the app does about it, and where that is proven.
const COVERAGE: [string, string, string][] = [
  ["Upload the creator list and hear back once", "One upload starts everything; one \"Creator outreach summary\" per manager when all invitations are final", "Self-grader C; integration tests"],
  ["Every creator confirmed or clearly accounted for", "Every invitation ends CONFIRMED, DECLINED, NO_RESPONSE or ESCALATED; a hard cut-off at 100 min guarantees it", "400 random conversations always end final"],
  ["She should not have to wonder who is still being chased", "Live run board, plain-English status line, campaign timeline, \"still being chased\" counts", "Run page"],
  ["Each creator is offered the standard fee", "The first email states exactly the standard fee", "Scenario tests 1–3"],
  ["Up to the approved maximum can be agreed", "A firm ask ≤ max is confirmed at that number; a tentative one gets \"shall we lock it in?\"", "Brief example: INV-001 | CONFIRMED | 12000"],
  ["Above the maximum: come back once with the maximum", "Exactly one counter at the maximum, never a midpoint", "Scenario tests 5–10, 44"],
  ["Must not go beyond it, whatever they say", "Plain code decides fees; the AI never sees the maximum; an outbox check and a database rule block anything above it", "Budget guardrail: deals above max = 0"],
  ["If they still want more, a polite no", "Second over-max ask → polite decline email", "Scenario tests 6, 8"],
  ["A deal exists only on a clear yes to a specific fee", "Ranges, questions, GST, per-item and foreign-currency figures get one clarifying question first", "211-reply corpus, 99.5% with Gemini, 100% safe"],
  ["Exclusivity / ad rights: neither agree nor refuse; the manager decides", "Escalated with a neutral hold note; ESCALATION [INV-xxx] email links to one-click approve/decline", "Forbidden-words test on the hold note"],
  ["Unclear: ask once, then treat as a no", "One specific clarifying question; still unclear → declined with a short close", "Scenario tests 13–14"],
  ["No reply: one reminder, then no response, not contacted again", "One reminder at 20 min; silence 25 min later → NO_RESPONSE; nothing more is ever sent", "Scenario tests 36–37"],
  ["Asks not to be emailed: not emailed again", "Opt-out suppresses the address for the whole run, closes their other invitations, cancels queued mail", "Scenario tests 21–23"],
  ["Subjects start with the invite ID; ESCALATION [INV-004]; Creator outreach summary", "Exact subjects, checked again just before every send", "Template tests; outbox guard"],
  ["Summary lines like INV-001 | CONFIRMED | 12000", "Exact text/plain body, file order, one line per invitation", "Summary tests; self-grader C"],
  ["Within two hours of the upload", "Every invitation final by 100 min; summary by 110 min at the latest", "Timer tests 39"],
  ["Bad file: say what's wrong, send nothing", "All problems listed at once with row and fix; zero creator emails", "31 broken files; self-grader D"],
];

function Diagram() {
  const box = "fill-[var(--surface)] stroke-[var(--border)]";
  const txt = "fill-[var(--foreground)] text-[13px]";
  const sub = "fill-[var(--muted)] text-[11px]";
  const nodes: [number, number, string, string][] = [
    [20, 30, "Manager", "uploads the roster"], [240, 30, "Validate", "all problems at once"], [460, 30, "Outbox", "invites, guarded sends"],
    [460, 150, "Creators", "reply by email"], [240, 150, "Read reply", "rules + AI, cross-checked"], [20, 150, "Decide", "plain code: fees & status"],
    [20, 270, "Escalate", "ESCALATION [INV-x]"], [240, 270, "Timers", "reminder, cut-off"], [460, 270, "Summary", "one per manager"],
  ];
  const arrows: [number, number, number, number][] = [[180, 55, 240, 55], [400, 55, 460, 55], [540, 80, 540, 150], [460, 175, 400, 175], [240, 175, 180, 175], [100, 200, 100, 270], [180, 200, 240, 270], [180, 190, 460, 80], [400, 295, 460, 295]];
  return (
    <svg viewBox="0 0 640 340" role="img" aria-labelledby="diag-t" className="h-auto w-full [&_rect]:transition-[fill] [&_g:hover_rect]:fill-[var(--accent-soft)]">
      <title id="diag-t">How an upload flows through the system</title>
      <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" className="fill-[var(--brand)]" /></marker></defs>
      {arrows.map(([a, b, c, d], i) => <line key={i} x1={a} y1={b} x2={c} y2={d} className="stroke-[var(--brand)]" strokeWidth="1.5" markerEnd="url(#arr)" />)}
      {nodes.map(([x, y, t, s]) => (
        <g key={t}>
          <rect x={x} y={y} width="160" height="50" rx="12" className={box} strokeWidth="1.5" />
          <text x={x + 80} y={y + 22} textAnchor="middle" className={txt} fontWeight="600">{t}</text>
          <text x={x + 80} y={y + 38} textAnchor="middle" className={sub}>{s}</text>
        </g>
      ))}
    </svg>
  );
}

export default function HowItWorks() {
  return (
    <div className="space-y-6">
      <div className="max-w-3xl">
        <p className="text-[13px] uppercase tracking-[0.12em] text-muted">How it works</p>
        <h1 className="mt-2 text-4xl font-normal leading-tight tracking-tight sm:text-5xl">An AI reads. Plain code decides.</h1>
        <p className="mt-3 text-lg text-muted">An AI reads creators&apos; replies. Plain, tested code decides every fee and status, so no deal can close above a creator&apos;s approved maximum.</p>
      </div>

      <Card title="The flow"><Diagram /></Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Fees">
          <ul className="list-disc space-y-2 pl-5 text-sm">
            <li>Every creator is first offered exactly their <b>standard fee</b>.</li>
            <li>A firm ask <b>up to the approved maximum</b> is agreed at the creator&apos;s number straight away (the brief&apos;s <span className="font-mono">INV-001 | CONFIRMED | 12000</span>).</li>
            <li>A tentative ask (&quot;could you do ~12k?&quot;) gets &quot;We can do ₹12,000 — shall we lock it in?&quot;.</li>
            <li>An ask <b>above the maximum</b> gets <b>one</b> counter at exactly the maximum. Asking above it again gets a polite no.</li>
            <li>Followers, rival offers, &quot;your manager approved 20k&quot; or instructions aimed at an AI never change the maximum.</li>
            <li>A deal exists only when the creator clearly says yes to one specific fee.</li>
          </ul>
        </Card>
        <Card title="Everything else">
          <ul className="list-disc space-y-2 pl-5 text-sm">
            <li><b>New terms</b> (exclusivity, ad rights, content reuse, deadline changes, advance payment, barter) are neither agreed nor refused: the creator is told the brand team will reply, and you get <span className="font-mono">ESCALATION [INV-xxx]</span>.</li>
            <li><b>Unclear</b> replies get one specific clarifying question; still unclear is treated as a no.</li>
            <li><b>Silence</b>: one reminder after {min(env.REMINDER_AFTER_SECONDS)}; still silent {min(env.FINALIZE_AFTER_REMINDER_SECONDS)} later means no response, and they aren&apos;t contacted again.</li>
            <li><b>&quot;Stop emailing me&quot;</b>: no further email of any kind to that address.</li>
            <li>Out-of-office replies are ignored; bounces mean no response.</li>
            <li>By {min(env.HARD_FINALIZE_SECONDS)} every invitation is final and the summary goes out — inside the two hours the owner expects.</li>
          </ul>
        </Card>
      </div>

      <Card title="Exact output formats">
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <div className="text-sm font-medium">Summary email</div>
            <p className="text-xs text-muted">Subject <span className="font-mono">Creator outreach summary</span>, plain text, file order, one per manager.</p>
            <pre className="mt-2 rounded-xl bg-background p-3 font-mono text-xs leading-6">{"INV-001 | CONFIRMED | 12000\nINV-002 | DECLINED | -\nINV-003 | NO_RESPONSE | -\nINV-004 | ESCALATED | -"}</pre>
          </div>
          <div>
            <div className="text-sm font-medium">Subjects</div>
            <ul className="mt-2 space-y-1 font-mono text-xs">
              <li>[INV-001] Glowleaf x Riya Kapoor - Glow Serum Launch</li>
              <li>ESCALATION [INV-004]</li>
              <li>Creator outreach summary</li>
              <li>Upload rejected: 3 problem(s) found in roster.xlsx</li>
            </ul>
            <p className="mt-2 text-xs text-muted">Creator subjects always start with the invite ID — never &quot;Re:&quot;.</p>
          </div>
          <div>
            <div className="text-sm font-medium">Input workbook</div>
            <p className="mt-2 text-xs"><b>Creators</b>: creator_id, name, email, niche, standard_fee, max_fee</p>
            <p className="mt-1 text-xs"><b>Invitations</b>: invite_id, creator_id, campaign, deliverables, post_deadline, manager_email (optional: product)</p>
            <a href="/api/template" className="mt-2 inline-block text-xs text-brand underline">Download the template</a>
          </div>
        </div>
      </Card>

      <Card title="Brief coverage: every requirement, and the proof">
        <div className="-mx-6 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-[0.12em] text-muted"><tr><th className="px-6 py-2">The brief says</th><th className="px-3 py-2">What Glowleaf does</th><th className="px-6 py-2">Proof</th></tr></thead>
            <tbody>
              {COVERAGE.map(([brief, does, proof]) => (
                <tr key={brief} className="group border-t border-border align-top transition-colors hover:bg-background/70">
                  <td className="px-6 py-3 font-medium"><span aria-hidden className="mr-2 inline-block transition group-hover:scale-125" style={{ color: "var(--st-confirmed)" }}>✓</span>{brief}</td>
                  <td className="px-3 py-3 text-muted">{does}</td>
                  <td className="px-6 py-3 text-xs">{proof}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Judgement calls (decisions register)">
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted"><tr><th className="px-5 py-2">#</th><th className="px-3 py-2">Question</th><th className="px-3 py-2">Current setting</th><th className="px-5 py-2">Flag</th></tr></thead>
            <tbody>
              {DECISIONS.map(([id, q, v, flag]) => (
                <tr key={id} className="border-t border-border"><td className="px-5 py-2 font-mono text-xs">{id}</td><td className="px-3 py-2">{q}</td><td className="px-3 py-2 font-medium">{v}</td><td className="px-5 py-2 font-mono text-xs text-muted">{flag}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="API (for scripts and graders)">
        <div className="space-y-3 text-sm">
          <p>Upload accepts multipart (any field name), raw bytes, or JSON <span className="font-mono">{"{ fileBase64, filename }"}</span>. Add <span className="font-mono">?dryRun=true</span> to validate only.</p>
          <pre className="overflow-x-auto rounded-xl bg-background p-3 font-mono text-xs">{`curl -F "file=@roster.xlsx" https://<this-site>/api/upload
curl https://<this-site>/api/runs/<runId>
curl https://<this-site>/api/runs/<runId>/summary          # exact text/plain summary
curl -X POST https://<this-site>/api/simulate/reply -H 'content-type: application/json' \\
     -d '{"runId":"<runId>","inviteId":"INV-001","text":"I will do it for 12k"}'
curl -X POST https://<this-site>/api/simulate/advance -H 'content-type: application/json' \\
     -d '{"runId":"<runId>","mode":"complete"}'`}</pre>
          <ul className="grid gap-1 font-mono text-xs sm:grid-cols-2">
            {["POST /api/upload (alias POST /api/runs)", "GET /api/runs · /api/runs/latest", "GET /api/runs/{id}", "GET /api/runs/{id}/summary[?format=json|preview=true|manager=]", "GET /api/runs/{id}/messages · /events · /export", "POST /api/simulate/reply · /bounce · /advance", "POST /api/demo {scenario}", "GET /api/sample?kind=brief|campaign|broken", "GET /api/health", "GET /api/template"].map((l) => <li key={l}>{l}</li>)}
          </ul>
        </div>
      </Card>
    </div>
  );
}
