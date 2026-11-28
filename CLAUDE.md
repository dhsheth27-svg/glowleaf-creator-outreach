# CLAUDE.md — Glowleaf Creator Outreach Agent

**SPEC.md is the source of truth. Read it fully before any work and re-read the relevant section before each phase.**

## Who you're working with
Devansh is a business student (no prior tech background) building this for a graded university assignment. Explain steps in plain language, give click-by-click instructions for dashboards (GitHub, Vercel, Neon, Resend, Upstash, Anthropic, cron-job.org), and ask before anything that costs money. He does purchases and logins himself.

## How grading works (never forget)
An automated script uploads workbooks and checks what comes back. Exact formats matter more than anything cosmetic. Production link must open with no login. Repo must be public with no secrets. Vercel must run the same commit as GitHub `main`.

## Non-negotiables
1. LLM reads replies; **plain code decides** fees and statuses. LLM output never reaches email templates or numbers.
2. No fee above the creator's `max_fee` is ever offered, confirmed or written (engine + dispatch guard + DB CHECK).
3. Exact subjects: creator emails start with `[INV-xxx]` (never "Re:"), `ESCALATION [INV-xxx]`, `Creator outreach summary`.
4. Exact summary body: `INV-001 | CONFIRMED | 12000` per line, file order, nothing else, text/plain.
5. Any validation error → report all errors at once, send zero creator emails.
6. Opt-out → zero further emails to that address. NO_RESPONSE → zero further emails.
7. Every invitation is final, and the summary sent, within two hours. One summary per manager, guarded against duplicates.
8. Never return an unhandled 500; never crash a page.
9. `src/core` stays pure (no DB/network/clock) and fully tested.

## Workflow
- Work in the phases of SPEC.md §21. After each: `npm run lint && npm run typecheck && npm test`, fix, commit (conventional messages), report to Devansh.
- Ambiguity → implement the SPEC.md §22 default behind its flag and log it in DECISIONS.md.
- Unsure about a third-party API → check official docs; don't guess.

## Commands (keep updated as you build)
- `npm run dev` — local app
- `npm test` — all tests (PGlite + console transport + mocked classifier)
- `npm run fixtures` — regenerate fixture workbooks
- `npm run eval:llm` — run reply corpus through the real classifier
- `npm run e2e -- --base <url>` — self-grader against a deployment (rubric table)
- Deploy: `vercel deploy --prod --scope mesa-9b46` (until Vercel's Git link works), then check `/api/health` commit = `main`
- `npm run db:migrate` — apply Drizzle migrations

Next.js 16 differs from older versions: read `AGENTS.md` and `node_modules/next/dist/docs/` before using a Next.js API.
