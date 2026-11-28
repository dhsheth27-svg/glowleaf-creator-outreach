# Plan

## What we're building
A public web app (no login) where Glowleaf's brand manager uploads a creator roster workbook. With no further
human help it then emails every invited creator, reads their replies, agrees fees only within each creator's
approved maximum, escalates out-of-scope requests (`ESCALATION [INV-xxx]`), reminds silent creators once, and
within two hours sends the manager one `Creator outreach summary` with lines like `INV-001 | CONFIRMED | 12000`.
A broken workbook gets every problem reported at once and zero creator emails.

Grading is an automated script, so exact formats and never crashing matter more than looks. SPEC.md is the
source of truth; CLAUDE.md holds the short rules.

## Phases (SPEC §21) — test, commit and report after each

Status (29 Nov 2026): 0, 1, 2, 3, 4, 7, 8, 9 done and live. Next: 5 (AI reader) and 6 (real email).

| # | Phase | Done when | Needs from Devansh |
|---|---|---|---|
| 0 | Scaffold: Next.js 16 + TS strict + Tailwind + Vitest + CI + env checks + `/api/health` + footer build SHA | Live URL opens in incognito, CI green, health shows the commit | Approve public GitHub repo + Vercel project |
| 1 | Workbook parser, validator, error catalogue, fixture generator | All fixtures in SPEC §18.1 behave | — |
| 2 | Pure rules: money reader, quote stripping, auto-reply/bounce, rules classifier, merge, `decide`, timers, templates, summary | SPEC §18.2 + §18.4 tests pass, full engine coverage | — |
| 3 | Database (Neon + Drizzle), upload API, outbox, run status APIs | Valid upload queues invites; invalid queues none | Create Neon project (free) |
| 4 | Simulator, virtual clock, tick, completion + one summary per manager, escalation emails | Integration suite passes | — |
| 5 | Claude classifier (forced tool use), 150+ reply corpus, eval script | ≥95% exact, 100% safety | Anthropic API key (**paid, ask first**) |
| 6 | Real email: Resend send/receive, reply tokens, threading, webhooks; QStash + cron-job.org | Real Gmail/Outlook round trip | Domain (**paid, ask first**), Resend, Upstash, cron-job.org accounts |
| 7 | UI: upload, live run board, drawer, simulator panel, how-it-works | Accessible, no console errors, empty DB OK | — |
| 8 | Hardening: rate limits, fuzzing, concurrency, e2e self-grader on production | e2e passes on production | — |
| 9 | Docs + demo script | Rubric checklist ticked in README | Records the demo video |

## Open questions (none block Phases 0–4)
1. **Domain for email (Phase 6, costs money).** Resend only delivers to arbitrary addresses from a verified
   domain. A cheap `.in`/`.xyz` domain is enough. Decide before Phase 6.
2. **Anthropic API key (Phase 5, costs money).** Without it the app still runs on the rules-only reader.
3. **How the grader checks email.** It may read our API (`/api/runs/{id}/summary`) rather than a mailbox; we
   support both. Worth asking the instructor which, and whether validation errors should be HTTP 422 or 200
   (flag D8).

4. **The template's own deadline is 2026-12-15.** From 16 December the example file fails with
   `ERR_DEADLINE_PAST`, as the brief's rules require. If grading might run after that, set
   `ALLOW_PAST_DEADLINE=true` (past dates become a warning). Worth confirming the grading date.

Defaults for everything else the brief leaves open are in DECISIONS.md.
