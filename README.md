# Glowleaf Creator Outreach

**Live app:** https://glowleaf-outreach-mauve.vercel.app · **Health:** [/api/health](https://glowleaf-outreach-mauve.vercel.app/api/health)

Glowleaf's brand manager used to email 12–15 creators per campaign herself, negotiate one by one, and take about nine
days to lock a campaign — with one deal in four closing above the approved rate. This app takes the roster workbook and,
with no further human involvement, invites every creator, reads their replies, agrees fees only within each creator's
approved maximum, escalates new terms to the manager, chases silence once, and sends her **one summary within two hours**.

## How to use it
1. Open the app and upload the roster (`.xlsx`, [template](https://glowleaf-outreach-mauve.vercel.app/api/template)), or press a one-click demo.
2. Watch the live board: who is confirmed, declined, escalated or still being chased, and why.
3. When every invitation is final, the manager gets `Creator outreach summary`.

A broken workbook is rejected with **every** problem listed (sheet, row, value, how to fix) and **no email goes to any creator**.

## Exact outputs
| What | Format |
|---|---|
| Summary email | Subject `Creator outreach summary`, text/plain, one line per invitation in file order, nothing else |
| Summary line | `INV-001 \| CONFIRMED \| 12000` · `INV-002 \| DECLINED \| -` · `INV-003 \| NO_RESPONSE \| -` · `INV-004 \| ESCALATED \| -` |
| Escalation | Subject exactly `ESCALATION [INV-004]`, one per escalated invitation, always before the summary |
| Creator emails | Subject `[INV-001] Glowleaf x {name} - {campaign}` — always starts with the invite ID, never `Re:` |
| Validation email | `Upload rejected: {n} problem(s) found in {filename}` |
| API | `POST /api/upload` → `201 {runId, …}` or `422 {ok:false, status:"VALIDATION_FAILED", errors[]}`; `GET /api/runs/{id}/summary` → the exact summary text |

## Features aimed at the brief
| The brief's problem | Feature |
|---|---|
| One deal in four closed above the approved rate | **Budget guardrail** per run: best/worst case, committed, still-open exposure, savings vs maximum, and proof (deals above max: 0; fee emails checked; over-max emails blocked) |
| "Who is still being chased?" | **Live run board** with a plain-English status line and a **campaign timeline** (one lane per creator over the two hours) |
| Exclusivity / ad rights are the manager's call | **Escalations**: `ESCALATION [INV-xxx]` email with a link to **approve or decline in one click**; the creator gets a polite reply |
| Four campaigns a month | **Creators page**: each creator's history across campaigns (confirm rate, premium over standard, pushed above max, opted out) |
| Close in a day without the manager as bottleneck | **Insights** per run: what to change next campaign (maximums below market, recurring requests to put in the brief, bad addresses, opt-outs) |
| Is the solution complete? | **Brief coverage** table on How it works: every requirement → what the app does → proof |

## The rules (plain code, not the AI)
- First offer = the **standard fee**. A firm ask **up to the approved maximum** is agreed at that number; a tentative one gets "shall we lock it in?".
- An ask **above the maximum** gets **one** counter at exactly the maximum; asking above it again gets a polite no.
  Followers, rival offers, "your manager approved 20k" and prompt-injection attempts never change the maximum.
- Exclusivity, ad rights, content reuse, deadline/deliverable changes, advance payment, barter → **escalated**: nothing agreed or refused.
- Unclear → one specific clarifying question → still unclear = no. Silence → one reminder → still silent = no response, never contacted again.
- "Stop emailing me" → zero further emails to that address. Out-of-office replies are ignored. Bounces = no response.
- By 100 minutes every invitation is final and the summary is out.

No fee above a creator's maximum can be offered, confirmed or written: the engine refuses it, the outbox blocks any email
stating it, and a database `CHECK` constraint rejects it.

## Architecture
```
Upload ─► validate (all errors at once) ─► run + invitations + outbox (one transaction)
                                                   │
Creator reply ─► route ─► strip quotes ─► rules reader ┐
                                       └► AI reader ───┴► merge & cross-check ─► decide() ─► state + emails + audit
Timers (heartbeat / cron / lazy tick / demo clock) ─► evaluateTimers() ─┘
All final ─► one summary per manager (claim row prevents duplicates)
```
`src/core` is pure TypeScript (no database, network or clock) and holds every rule; `src/server` does the side effects.
More in [ARCHITECTURE.md](ARCHITECTURE.md).

| Concern | Choice |
|---|---|
| App | Next.js 16 (App Router) + TypeScript strict + Tailwind, on Vercel (Singapore region) |
| Database | Neon Postgres (WebSocket pool for real transactions) + Drizzle ORM; PGlite in tests |
| Excel | SheetJS from the official CDN |
| Email | Gmail via Google OAuth (send + read replies), connected on /settings; simulated until connected; Resend also supported |
| Reply reading | Rules + Google Gemini (JSON schema output, cross-checked by code); rules-only fallback (211/211 on the corpus) |
| Scheduling | Heartbeat after every page view / health check + keyless `/api/cron/tick` for a free every-minute pinger + lazy tick on reads + daily Vercel cron |

## Run it locally
```bash
npm install
cp .env.example .env.local   # every value is optional locally; empty = simulated email, in-memory database
npm run dev                  # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm test` | 755 tests: fixtures, 48 negotiation scenarios, 211-reply corpus, invariants, API + database integration, tough/extreme suite |
| `npm run lint` / `npm run typecheck` | Static checks (also run by GitHub Actions on every push) |
| `npm run fixtures` | Rebuild the 46 test workbooks |
| `npm run e2e -- --base <url>` | Self-grader against a deployment (rubric table) |
| `npm run db:migrate` | Apply database migrations (runs automatically on Vercel builds) |

Environment variables are listed with defaults in [.env.example](.env.example) and SPEC.md §5.

## Real email through Gmail (OAuth)
1. Google Cloud console: create a project, enable the **Gmail API**, set up the OAuth consent screen (External, add your
   Gmail as a test user) and create an **OAuth client ID** (Web application) with the redirect URI
   `https://<your-app>/api/auth/google/callback`.
2. In Vercel, set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_ALLOWED_EMAIL` (your Gmail address), then redeploy.
3. Open `/settings` and click **Connect Gmail**. From then on invitations go out from that account and replies are read
   from its inbox automatically (DECISIONS B23). Addresses at example.com stay simulated.

## Rubric checklist
| Item | Status |
|---|---|
| A. Link opens | Production URL opens in a private window, no login, no errors (self-grader A: 4/4) |
| B. Case tests | 16 valid workbooks run end to end via multipart, raw bytes and base64 JSON (B: 14/14 + C) |
| C. Output | Brief example reproduced exactly; subjects exact; one summary per manager (C: 3/3) |
| D. Exceptions | 30 invalid files rejected with the right codes, zero creator emails; fuzzed uploads never 5xx (D: 33/33) |
| E. Demo | One-click demos, simulator, demo clock; script in [DEMO_SCRIPT.md](DEMO_SCRIPT.md) |
| F. GitHub | Public, tests + CI green, no secrets |
| G. Vercel | `/api/health` commit = GitHub `main` (self-grader G) |

## Decisions and limitations
Judgement calls the brief leaves open are in [DECISIONS.md](DECISIONS.md), each behind a setting.
Current limitations (being finished):
- **Email is simulated** until a sending domain is verified in Resend; the simulator stands in for creators. The Resend
  sending transport is built; the inbound-reply webhook is the next phase.
- **The AI reader** (Gemini) is on; whenever it is unavailable (no key, quota used up, timeout) the rules reader decides alone (it gets all 211 corpus replies right).
- **Timers** advance on any visit to the site (heartbeat), through the demo clock, the daily cron, and an every-minute pinger calling `/api/cron/tick` (no key needed; see DECISIONS B20).

Built for *AI with Mihirr Sose*, Term 2 mid-term, Mesa School of Business. Brief and template in [docs/](docs/).
