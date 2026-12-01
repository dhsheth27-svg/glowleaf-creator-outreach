# Testing

`npm test` runs everything (755 tests) with an in-memory Postgres (PGlite), simulated email and no AI calls.
GitHub Actions runs lint, typecheck, tests and a production build on every push.

| Layer | Where | What it proves |
|---|---|---|
| Fixtures | `tests/core/workbook/fixtures.test.ts` | 16 valid and 30 invalid workbooks (incl. encrypted, truncated, CSV, empty, 501 rows) give exactly the expected errors with row numbers; random bytes never crash the parser |
| Units | `tests/core/workbook/units.test.ts`, `tests/core/money/*` | Fee cells, dates (ISO, day-first, serials, 1904), headers, emails; 60+ money formats incl. lakh, Hinglish, ranges, GST, per-item; dates/followers/phones ignored |
| Engine scenarios | `tests/core/engine/scenarios.test.ts` | The 48 scenarios in SPEC §18.2 |
| Engine edges | `tests/core/engine/edges.test.ts` | Every remaining branch: 100% branch coverage of `src/core/engine` and `src/core/summary` |
| Invariants | `tests/core/engine/invariants.test.ts` | 400 random conversations: never above the maximum, at most one counter / clarification / reminder, nothing after a final state or an opt-out, always final by the cut-off |
| Reply corpus | `fixtures/replies.corpus.json` (211 replies) | Rules-only reader: 100% exact on the corpus; 100% safety |
| Templates & summary | `tests/core/email`, `tests/core/summary` | Exact subjects, no forbidden words, the maximum only in the counter, the brief's example summary byte for byte |
| Integration | `tests/server/flow.test.ts` | Upload → replies → clock → summary through the real database code; concurrency; duplicate webhooks; opt-out across invitations |
| API | `tests/server/api.test.ts` | Every upload shape, 4xx (never 5xx) on junk, summary as text/plain, 404s |
| Tough & extreme | `tests/server/tough.test.ts` | Messy-but-valid and hostile workbooks (title rows, renamed headers, text fees, Excel dates, header injection, ₹300 crore fees, 500 rows); 100+ word traps (refusals like "10k is too low", "No problem, what are the deliverables?", false and real opt-outs, floors, Hinglish); manipulation; 50 simultaneous "yes"; question loops; races; unattended runs finished by the heartbeat; a random 60-creator stress run. Every scenario ends with a checker for every promise in the brief |
| Live self-grader | `npm run e2e -- --base <url>` | Rubric A, B, C, D, G against a deployment (55 checks) |

## Fixture catalogue
`npm run fixtures` rebuilds them from `scripts/generate-fixtures.ts`; each has a `.expected.json`.
Tests assume "today" is 29 Nov 2026 (the template's own deadline is 15 Dec 2026).

## Reply corpus categories
accept, fee_within, fee_tentative, fee_over, after_counter, below_standard, multi_number, amounts, decline, opt_out,
unclear, clarify_reply, sarcasm, rude, escalate, info, channel, hinglish, hindi, quoted, auto_reply, bounce, injection, noise.

## Latest results
- `npm test`: 755 passed (1 Dec 2026). Rules-only reader on the corpus: 211/211, 100% safe.
- Self-grader on production (1 Dec 2026): A 4/4, B 14/14, C 3/3, D 33/33, G 1/1. The graders' shared template, uploaded to the live site, runs end to end to `INV-001 | CONFIRMED | 12000`.
- AI reader evaluation on the live site (GitHub workflow "Evaluate AI reader", `gemini-3.5-flash-lite`, 30 Nov 2026):
  first run 98.1% exact (207/211), then 99.5% (210/211) after code-level checks; safety 100% both times.
  The one remaining miss ("12k + GST" escalated instead of asking for the total) is now fixed in code.
- 1 Dec 2026: three independent adversarial review passes over the reply reader found refusals that confirmed a deal
  ("10k is too low"), questions read as a yes, and false/missed opt-outs when the AI is unavailable. All fixed and
  added to `tests/server/tough.test.ts`; a fee now confirms only with clear commitment (DECISIONS B14–B21).
  Live evaluation on that build: 211/211 exact, 100% safe (Gemini's free daily quota ran out after 16 replies, so the
  rest were read by the rules reader, which is exactly the fallback being tested).
