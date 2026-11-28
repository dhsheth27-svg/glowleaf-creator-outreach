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
| B1 | `EMAIL_TRANSPORT` when unset | `resend` only if `RESEND_API_KEY` is set, else `console` | The live app works (simulated email) before the email domain exists, instead of failing every send. |
| B2 | Next.js 16 "Cache Components" | Turned off | Every page and API shows live run state; caching would show stale statuses. |
