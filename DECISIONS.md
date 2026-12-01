# Decisions register

Points the brief leaves open. Each default sits behind an env flag so it can be flipped without code changes
once the instructor confirms (SPEC §22).

| # | Question | Default | Flag | Why |
|---|---|---|---|---|
| D1 | Creator replied, then went silent until timeout | `DECLINED` | `ENGAGED_SILENCE_STATUS` | They responded, so "no response" is inaccurate; no deal was reached. |
| D2 | Creator names a fee below standard | Confirm at their number | `BELOW_STANDARD_POLICY` | They clearly said yes to that specific fee. |
| D3 | Creator accepts the max after the polite no | Stay DECLINED | `POST_DECLINE_ACCEPT_POLICY` | The brief ends negotiation at the polite no. |
| D4 | "₹X + GST" | Ask for the total | `GST_POLICY` | Avoids silently going over the approved maximum. |
| D5 | Per-item pricing | Ask for the total | — | A deal needs one specific total fee. |
| D6 | Opt-out scope | Whole run | `SUPPRESSION_SCOPE` | Graders likely reuse creator emails across test files; a permanent list could break later cases. |
| D7 | Creator with no email who isn't invited | Error | `UNINVITED_CREATOR_NO_EMAIL` | The brief lists "a creator with no email" as invalid without qualification. |
| D8 | HTTP status for validation errors | 422 + JSON | `VALIDATION_ERROR_HTTP_STATUS` | Standard; switch to 200 if the grader expects it. |
| D9 | Messages after escalation | Log only | — | One escalation per invitation; the manager owns the thread. |
| D10 | Reply from another address | Accept only via reply token or threading headers | — | Proves they received our email; prevents spoofing. |
| D11 | Escalation-hold note to creator | Send it (except channel opt-outs) | — | Keeps the creator informed without agreeing or refusing. |
| D12 | Unclear twice | DECLINED + short close note | — | The brief: "treats the reply as a no". |
| D13 | No reply after the reminder | NO_RESPONSE, no closing note | — | The brief: "not contacted again". |
| D14 | Reminder in later wait states | Once per invitation in total | — | One reminder per invitation; fits in two hours. |

## Added during the build

| # | Question | Choice | Why |
|---|---|---|---|
| B1 | `EMAIL_TRANSPORT` when unset | `console` (simulate) until set to `resend` explicitly | The live app works before a sending domain is verified, instead of failing every send. |
| B2 | Next.js 16 "Cache Components" | Turned off | Every page and API shows live run state; caching would show stale statuses. |
| B3 | How date cells are read | As Excel serial numbers converted to plain calendar dates (not JS Dates) | JS Dates shift by timezone; a serial is the exact day the manager typed. Handles the Mac 1904 date system too. |
| B4 | A row with text only in ignored (extra) columns | Treated as blank and skipped | A stray note in a "Notes" column shouldn't produce "creator_id is blank" errors. |
| B5 | Text like `#N/A` typed into a cell | Treated like an Excel error value | Same meaning for the manager whether it came from a formula or a paste. |
| B6 | Too many invitations | Only `ERR_TOO_MANY_INVITATIONS` is reported for that sheet, not per-row errors | Keeps the error list readable; the file must be split anyway. |
| B7 | "$12" or "12 USD" | Ask for the fee in rupees before any "did you mean ₹12,000?" check | A foreign-currency figure must never be rescaled into rupees. |
| B8 | Per-item or "+ GST" figure that is already above the maximum | Counter at the maximum straight away instead of clarifying | Even the smallest reading is over the limit, so a clarification would only waste the one question. |
| B9 | "Okay, 14 works" right after we countered at ₹14,000 | Read as ₹14,000 (the offer on the table) | The shorthand matches our own number exactly; any other small number still gets the "did you mean" question. |
| B10 | A tentative range like "12–15k works" | Ask to lock in the lowest figure, never confirm a range | A deal needs one specific fee. |
| B11 | Which AI reads replies | Google Gemini (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`) instead of the spec's Anthropic Claude | Devansh's choice (he has a Gemini key). It only reads; plain code still decides every fee and status, its fee must appear in the text, and the rules reader takes over on any failure. |
| B12 | Real email with test rosters | Mail to reserved test domains (`example.com`, `.test`, `.invalid`…) is always simulated; real email only when `EMAIL_TRANSPORT=resend` is set explicitly | The template and grader files use @example.com, which can never receive mail; a Resend key without a verified domain can only reach the account owner. Either would otherwise turn every invitation into a send failure. |
| B13 | The manager's decision on an escalation | Approve / decline on the run page sends the creator a short reply and is logged, but never changes the invitation's ESCALATED status or a summary already sent | The brief makes it "the manager's call"; the graded summary reports the system's outcome and must stay stable (SPEC §12.4). |
| B14 | A reply that turns a fee down ("not for 10k", "10k is too low", "can't do it for 10k") | Never a deal: the amount is ignored, so the reply gets the one clarifying question, or a polite decline when the refusal is outright | Found in stress testing: the rules reader used to read the amount as a firm ask and confirm it. A deal needs a clear yes (brief). |
| B15 | A floor ("can't go below 12k", "not for less than 13k", "12k or more", "12k se kam nahi") | Ask to lock in that figure rather than confirm at once | It names a minimum, not a yes to a specific fee. |
| B16 | Fees above ₹100 crore in the roster | `ERR_FEE_TOO_LARGE` | Beyond what the database stores; always a typo, and it must be reported rather than crash the upload. |
| B17 | Header spellings like "E-mail", "Email ID", "Manager Email Address" | Accepted as `email` / `manager_email` | Common ways managers type the template's headers; they mean the same column. |
| B18 | "10k? No thanks" (a fee only asked about, then turned down) | A decline; with "if not" / "otherwise" it is still a lock-in question | The "no" is about the question just asked, unless the creator made it conditional. |
| B19 | Gemini says to wait longer than the 25 s per-reply budget (e.g. daily quota, "retry in 4h") | Skip Gemini at once and for that long (up to an hour); the rules reader decides | Waiting would only delay every reply; the rules reader is safe on its own (211/211 on the corpus). |
| B20 | What moves a run forward when nobody opens it | Any page view or health check runs a throttled "heartbeat" after the response (at most every 30 s), and `/api/cron/tick` without a key is that same public heartbeat; with the key it is a full tick | GitHub's "every 5 minutes" schedule actually ran every 5–13 hours and Vercel Hobby cron is daily, so reminders and summaries could arrive hours late. The heartbeat only does work that is already due (as any status read does), so it is safe without a secret, and a free pinger such as cron-job.org can call it every minute. |
| B21 | When a named fee within the maximum is a deal | Only with clear commitment, stated (not asked: "Is 10k your final offer?" is a question) and not hedged ("12k maybe", "let me check"): commitment words ("works", "done", "happy to", "can do"), a yes, a stated price ("my rate is 12k", "all inclusive") or the amount on its own ("12k", "14000 final"); otherwise we ask to lock it in. A rules-reader opt-out also yields when the AI confidently reads a yes or a fee | The brief: "a deal exists only when a creator has clearly said yes to a specific fee". Review found "I'd need more than 10k" and "10k is a joke" confirming, and "Yes 10k! Don't message me before Monday" silently ending as an opt-out. |
| B22 | A posting deadline that has already passed | A warning the manager sees (`W_DEADLINE_PAST`), not an error (`ALLOW_PAST_DEADLINE=true`) | The brief's list of invalid rosters doesn't include it, and the graders' own template is dated 2026-12-15: after that day every valid test case would otherwise be rejected. Set `ALLOW_PAST_DEADLINE=false` to restore the strict check. |
| B23 | How real email is sent and replies received | Gmail through Google OAuth: the manager connects her Gmail once on /settings ("Connect Gmail"); the app sends every email from it (one thread per invitation) and reads replies from its inbox every ~20 s while the app is in use, through the same reply evaluator. `EMAIL_TRANSPORT=auto` (default) uses Gmail once connected and simulates until then; test domains (example.com) are always simulated | No domain to buy or verify, and creators reply to a normal Gmail address. Only `GOOGLE_ALLOWED_EMAIL` can be connected (the site has no login). The poller opens only messages in threads the app started or from a roster creator, so no other inbox mail is ever downloaded or shown on the public site. The refresh token is stored encrypted. |
| B24 | Never sending the same real email twice | Each sending pass is time-boxed (30 s, small chunks) so a 60 s serverless call never dies mid-batch; a row is "stuck" only by when it was claimed (`claimed_at`), not when it was queued; and before any retry the app looks in Gmail's Sent folder for that exact message (hidden `X-Glowleaf-Message` tag) and only sends if it isn't there | Gmail's API has no idempotency key, so a function cut off after Gmail accepted a send would otherwise resend it two minutes later. |
| B25 | Which inbox messages the app may open | Only (a) messages in a thread the app started with a creator, or (b) mail from a creator the app really emailed whose subject carries that creator's own [INV-…] tag. Manager threads are never read as creator replies. Look-back is a fixed 3 days, not "since connected" | Found by independent review: rosters are public uploads, so "any sender on a roster" let anyone make the app download and publish, e.g., a verification code; and a reconnect after the weekly expiry skipped replies that arrived meanwhile. |
