"use client";

import { useRef, useState, type CSSProperties } from "react";
import type { RunStatus } from "@/server/runs/status";
import { useInView, CountUp } from "./motion";
import { Card, inr, STATUS_STYLE, type Status } from "./ui";

// Run-page features aimed squarely at the brief: never overpay, know who is still being chased,
// and learn what to change before the next campaign.

const TONE = {
  good: { label: "Good", color: "var(--st-confirmed)", icon: "✓" },
  watch: { label: "Worth a look", color: "var(--st-noresponse)", icon: "!" },
  act: { label: "Needs you", color: "var(--st-escalated)", icon: "→" },
} as const;

export function InsightsPanel({ status }: { status: RunStatus }) {
  return (
    <Card title="What this run tells you" className="h-full">
      <ul className="space-y-3">
        {status.insights.map((x, i) => (
          <li key={i} className="slide-in group flex gap-3 rounded-2xl p-2 transition hover:bg-background/70" style={{ animationDelay: `${i * 80}ms` }}>
            <span aria-hidden className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white transition group-hover:scale-110" style={{ background: TONE[x.tone].color }}>{TONE[x.tone].icon}</span>
            <div>
              <div className="font-medium leading-snug">{x.title} <span className="sr-only">({TONE[x.tone].label})</span></div>
              <p className="mt-0.5 text-sm text-muted">{x.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The brief's "one deal in four closes above the approved rate", answered with numbers. */
export function BudgetGuardrail({ status }: { status: RunStatus }) {
  const b = status.budget;
  const g = status.guardrail;
  const { ref, inView } = useInView<HTMLDivElement>();
  const scale = Math.max(1, b.worstCase);
  const pct = (v: number) => `${(v / scale) * 100}%`;
  return (
    <Card title="Budget guardrail" className="h-full">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="text-xs text-muted">Committed so far</div>
          <div className="text-3xl font-semibold tracking-tight"><CountUp value={b.committed} format="inr" /></div>
        </div>
        <div className="text-right">
          <div className="text-xs text-muted">Can never exceed</div>
          <div className="text-xl font-semibold tabular-nums">{inr(b.worstCase)}</div>
        </div>
      </div>

      <div ref={ref} className="relative mt-5 h-4 rounded-full bg-brand-soft" role="img" aria-label={`Committed ${inr(b.committed)}, still open up to ${inr(b.stillOpenMax)}, ceiling ${inr(b.worstCase)}`}>
        <div className={`absolute inset-y-0 left-0 rounded-full bg-foreground ${inView ? "grow-x" : "opacity-0"}`} style={{ width: pct(b.committed) }} title={`Committed ${inr(b.committed)}`} />
        <div className={`absolute inset-y-0 rounded-r-full ${inView ? "grow-x" : "opacity-0"}`} style={{ left: pct(b.committed), width: pct(b.stillOpenMax), background: "repeating-linear-gradient(135deg, var(--accent) 0 4px, var(--accent-soft) 4px 8px)", "--d": "300ms" } as CSSProperties} title={`Still open, at most ${inr(b.stillOpenMax)}`} />
        <div className="absolute -top-1.5 h-7 w-0.5 rounded bg-muted" style={{ left: pct(b.bestCase) }} title={`Everyone at standard: ${inr(b.bestCase)}`} />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-foreground" />committed</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: "repeating-linear-gradient(135deg, var(--accent) 0 3px, var(--accent-soft) 3px 6px)" }} />still open (worst case)</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 rounded bg-muted" />everyone at standard ({inr(b.bestCase)})</span>
      </div>

      <ul className="mt-5 grid grid-cols-2 gap-2 text-sm">
        {[
          ["Saved vs approved max", inr(b.savedVsMax), true],
          ["Deals above a maximum", String(g.confirmedAboveMax), g.confirmedAboveMax === 0],
          ["Fee emails checked before sending", String(g.feeEmailsChecked), true],
          ["Emails blocked for an over-max fee", String(g.blockedOverMax), true],
        ].map(([k, v, ok]) => (
          <li key={k as string} className="rounded-2xl bg-background/60 p-3 transition hover:bg-brand-soft">
            <div className="text-xs text-muted">{k}</div>
            <div className="mt-0.5 flex items-center gap-1.5 font-semibold tabular-nums">
              {v}
              {ok && <span aria-hidden className="text-xs" style={{ color: "var(--st-confirmed)" }}>✓</span>}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

type Ev = { id: string; at: string; inviteId: string | null; type: string; explanation: string };

const EVENT_KIND = (t: string): "sent" | "reply" | "final" | "system" =>
  /INVITE_QUEUED|REMINDER|COUNTER|CLARIFY|LOCK_IN_REQUEST|INFO_ANSWER|CHANNEL_NOTE/.test(t) ? "sent"
  : /CONFIRMED|DECLINED|ESCALATED|OPTED_OUT|BOUNCED|TIMER_FINALIZE|HARD_DEADLINE|SEND_FAILED|LOOP_GUARD|PREVIOUSLY_OPTED_OUT|OPTED_OUT_ELSEWHERE/.test(t) ? "final"
  : /AUTO_REPLY|LATE_REPLY|MESSAGE_ON_ESCALATED|SENDER_MISMATCH|INJECTION/.test(t) ? "reply" : "system";

/**
 * One lane per creator across the two-hour window: when we wrote, when they replied, where it ended.
 * The answer to "who is still being chased?" at a glance.
 */
export function CampaignTimeline({ status, events, onPick }: { status: RunStatus; events: Ev[]; onPick: (id: string) => void }) {
  const start = new Date(status.startedAt).getTime();
  const end = Math.max(new Date(status.hardDeadlineAt).getTime(), new Date(status.runClockNow).getTime());
  const now = Math.min(new Date(status.runClockNow).getTime(), end);
  const x = (t: number) => `${Math.min(100, Math.max(0, ((t - start) / (end - start)) * 100))}%`;
  const wrap = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; title: string; body: string } | null>(null);
  const { ref, inView } = useInView<HTMLDivElement>();
  const byInvite = new Map<string, Ev[]>();
  for (const e of events) if (e.inviteId) byInvite.set(e.inviteId, [...(byInvite.get(e.inviteId) ?? []), e]);
  const ticks = [0, 30, 60, 90, 100].filter((m) => start + m * 60000 <= end);

  const show = (e: React.PointerEvent | React.FocusEvent, title: string, body: string) => {
    const box = wrap.current?.getBoundingClientRect();
    const r = (e.currentTarget as Element).getBoundingClientRect();
    if (!box) return;
    setTip({ x: r.left + r.width / 2 - box.left, y: r.top - box.top, title, body });
  };

  return (
    <Card title="Campaign timeline" actions={<span className="text-xs text-muted">One lane per creator · hover a dot for what happened</span>}>
      <div ref={wrap} className="relative">
        <div ref={ref} className="relative ml-[76px] h-5 text-[10px] text-muted">
          {ticks.map((m) => (
            <span key={m} className="absolute -translate-x-1/2" style={{ left: x(start + m * 60000) }}>{m === 100 ? "cut-off" : `${m} min`}</span>
          ))}
        </div>
        <ul className="space-y-1.5">
          {status.invitations.map((inv, li) => {
            const evs = (byInvite.get(inv.inviteId) ?? []).map((e) => ({ ...e, t: new Date(e.at).getTime() })).sort((a, b) => a.t - b.t);
            const s = (inv.status in STATUS_STYLE ? inv.status : "IN_PROGRESS") as Status;
            const lastT = inv.status === "IN_PROGRESS" ? now : evs.at(-1)?.t ?? now;
            const firstT = evs[0]?.t ?? start;
            return (
              <li key={inv.id} className="group grid grid-cols-[68px_1fr] items-center gap-2">
                <button type="button" onClick={() => onPick(inv.inviteId)} className="truncate text-left font-mono text-xs transition hover:text-accent focus-visible:outline-2 focus-visible:outline-accent">{inv.inviteId}</button>
                <div className="relative h-6 rounded-full transition-colors group-hover:bg-background/70">
                  {ticks.map((m) => <span key={m} aria-hidden className="absolute inset-y-0 w-px bg-border" style={{ left: x(start + m * 60000) }} />)}
                  <span
                    aria-hidden
                    className={`absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full ${inView ? "grow-x" : "opacity-0"}`}
                    style={{ left: x(firstT), width: `calc(${x(lastT)} - ${x(firstT)})`, background: STATUS_STYLE[s].color, opacity: 0.35, "--d": `${li * 40}ms` } as CSSProperties}
                  />
                  {evs.map((e) => {
                    const kind = EVENT_KIND(e.type);
                    return (
                      <button
                        key={e.id}
                        type="button"
                        aria-label={`${inv.inviteId}: ${e.explanation}`}
                        onClick={() => onPick(inv.inviteId)}
                        onPointerEnter={(ev) => show(ev, `${inv.inviteId} · ${e.type.replace(/_/g, " ").toLowerCase()}`, e.explanation)}
                        onPointerLeave={() => setTip(null)}
                        onFocus={(ev) => show(ev, `${inv.inviteId} · ${e.type.replace(/_/g, " ").toLowerCase()}`, e.explanation)}
                        onBlur={() => setTip(null)}
                        className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface transition hover:scale-150 focus-visible:outline-2 focus-visible:outline-accent ${inView ? "pop" : "opacity-0"} ${kind === "final" ? "h-3.5 w-3.5" : "h-2.5 w-2.5"}`}
                        style={{
                          left: x(e.t),
                          background: kind === "final" ? STATUS_STYLE[s].color : kind === "sent" ? "var(--foreground)" : kind === "reply" ? "var(--muted)" : "var(--border)",
                          "--d": `${200 + li * 40}ms`,
                        } as CSSProperties}
                      />
                    );
                  })}
                  {inv.status === "IN_PROGRESS" && (
                    <span aria-hidden className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2" style={{ left: x(now) }}>
                      <span className="absolute inset-0 animate-ping rounded-full opacity-50" style={{ background: "var(--st-progress)" }} />
                      <span className="absolute inset-0.5 rounded-full" style={{ background: "var(--st-progress)" }} />
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 pl-[76px] text-xs text-muted">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-foreground" />we emailed</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3.5 w-3.5 rounded-full" style={{ background: "var(--st-confirmed)" }} />final outcome (status colour)</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ background: "var(--st-progress)" }} />still being chased, now</span>
        </div>
        {tip && (
          <div role="tooltip" className="pointer-events-none absolute z-20 max-w-xs -translate-x-1/2 -translate-y-[calc(100%+10px)] rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs shadow-[var(--shadow-lift)]" style={{ left: tip.x, top: tip.y }}>
            <div className="font-semibold capitalize">{tip.title}</div>
            <div className="mt-0.5 text-muted">{tip.body}</div>
          </div>
        )}
      </div>
    </Card>
  );
}
