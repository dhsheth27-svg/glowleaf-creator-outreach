# Architecture

## System context
```mermaid
flowchart LR
  M[Brand manager] -- uploads roster --> App[Glowleaf Outreach<br/>Next.js on Vercel sin1]
  App -- invites, replies, reminders --> R[Resend]
  R -- email --> C[Creators]
  C -- replies --> R
  R -- webhook email.received / bounced --> App
  App -- escalations, summary --> M
  App <--> DB[(Neon Postgres)]
  App -- reads replies --> A[Google Gemini]
  Q[Heartbeat / cron-job.org / Vercel cron] -- tick --> App
```

## Layers
| Folder | Role | Rule |
|---|---|---|
| `src/core/workbook` | Parse + validate the roster | Pure, never throws |
| `src/core/money` | Fee cells and amounts in free text | Pure |
| `src/core/reply` | Quote stripping, auto-reply/bounce, rules reader, merge | Pure |
| `src/core/engine` | `decide()` and `evaluateTimers()` | Pure; the only place fees and statuses are decided |
| `src/core/email`, `src/core/summary` | Exact subjects, templates, summary lines | Pure |
| `src/server` | Database, outbox, inbound pipeline, scheduler, HTTP | Side effects |
| `src/app` | Pages and API routes | Thin |

## Inbound pipeline
```mermaid
flowchart TD
  W[Webhook or simulator] --> D{Seen before?}
  D -- yes --> X[200, do nothing]
  D -- no --> RT[Route: reply token → thread headers → subject+sender → sender only]
  RT -- none --> U[Unmatched inbox]
  RT --> P[Pre-process: HTML→text, strip quotes & signature, detect bounce / out-of-office]
  P --> RR[Rules reader]
  P --> L[AI reader, forced tool use, never sees the maximum]
  RR --> MG[Merge: AI fee must appear in the text; low confidence → unclear]
  L --> MG
  MG --> DE["decide() inside a row lock"]
  DE --> TX[(One transaction: state, outbox rows, audit events, suppressions)]
  TX --> DO[Dispatch outbox] --> CC[Check run completion]
```

## Negotiation state machine
```mermaid
stateDiagram-v2
  [*] --> PENDING_SEND
  PENDING_SEND --> WAIT_INITIAL: invite sent
  WAIT_INITIAL --> CONFIRMED: yes / ask ≤ max (firm)
  WAIT_INITIAL --> WAIT_LOCK_IN: tentative ask ≤ max
  WAIT_INITIAL --> WAIT_COUNTER: ask > max (counter at max, once)
  WAIT_INITIAL --> WAIT_CLARIFICATION: unclear (once)
  WAIT_INITIAL --> WAIT_AFTER_INFO: question answered
  WAIT_LOCK_IN --> CONFIRMED: yes
  WAIT_COUNTER --> CONFIRMED: yes / ask ≤ max
  WAIT_COUNTER --> DECLINED: still > max (polite no)
  WAIT_CLARIFICATION --> DECLINED: still unclear
  WAIT_INITIAL --> ESCALATED: new terms / channel opt-out
  WAIT_INITIAL --> DECLINED: no / opt-out
  WAIT_INITIAL --> NO_RESPONSE: bounce / silent after reminder
  CONFIRMED --> [*]
  DECLINED --> [*]
  NO_RESPONSE --> [*]
  ESCALATED --> [*]
```
Every wait state also reaches a final state through timers (one reminder, then close) and the 100-minute cut-off.

## Outbox
1. A decision writes its emails as `QUEUED` rows in the same transaction as the state change.
2. After commit, `dispatchOutbox()` claims rows with `FOR UPDATE SKIP LOCKED` and sends them with an idempotency key.
3. Last-line guards: suppressed recipient, a fee above the maximum, an already-closed invitation, or a malformed subject → not sent, logged.
4. Summaries wait until every escalation email for the run has gone.

## Scheduler
| Layer | Trigger |
|---|---|
| Heartbeat | After every page view or health check, every running run is ticked (at most every 30 s) |
| Every-minute pinger (cron-job.org) | `GET /api/cron/tick` (no key: the throttled heartbeat; with `?key=…`: a full tick) |
| Lazy tick | Any read of a run's status (at most every 15 s) |
| Vercel cron | Daily sweep |
| Demo clock | `POST /api/simulate/advance` moves one run's clock only |

## Never too much, never twice
- Fee cap: engine check + outbox guard + database `CHECK (final_fee <= max_fee_snapshot)` and friends.
- One summary per manager: unique `(run_id, lower(manager_email))` claim row.
- Duplicate webhooks: unique provider and Message-ID on inbound emails.
- Concurrent replies: row lock per invitation; outcome equals processing in arrival order.
