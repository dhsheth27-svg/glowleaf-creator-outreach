"use client";

import type { PortfolioStats } from "@/server/runs/status";
import { ColumnChart, SegmentedBar, TableView } from "./charts";
import { Card, inr, inrCompact, Stat, STATUS_ORDER, STATUS_STYLE } from "./ui";

/** Everything across every run: outcomes, money, activity. */
export function PortfolioDashboard({ s }: { s: PortfolioStats }) {
  const segments = STATUS_ORDER.map((k) => ({ key: k, label: STATUS_STYLE[k].label, value: s.counts[k], color: STATUS_STYLE[k].color }));
  const approvedMax = s.agreed + s.keptBelowMax;
  const usedPct = approvedMax ? Math.round((s.agreed / approvedMax) * 100) : 0;
  const aiPct = s.repliesRead ? Math.round((s.repliesReadByAi / s.repliesRead) * 100) : 0;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Agreed in fees" value={inrCompact(s.agreed)} hint={`${s.counts.CONFIRMED} creators confirmed`} accent />
        <Stat label="Kept below approved max" value={inrCompact(s.keptBelowMax)} hint="money not spent" />
        <Stat label="Confirm rate" value={s.confirmRate == null ? "—" : `${s.confirmRate}%`} hint="of finished invitations" />
        <Stat label="Invitations" value={s.invitations.toLocaleString("en-IN")} hint={`${s.counts.IN_PROGRESS} still in progress`} />
        <Stat label="Runs" value={s.runs} hint={`${s.runsComplete} complete`} />
        <Stat label="Time to lock" value={s.avgMinutesToComplete == null ? "—" : `${s.avgMinutesToComplete} min`} hint="average, vs ~9 days by hand" />
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="Where every invitation ended" className="lg:col-span-3">
          <SegmentedBar segments={segments} height={22} />
          <TableView head={["Status", "Invitations"]} rows={segments.map((x) => [x.label, x.value])} />
        </Card>
        <Card title="Budget used" className="lg:col-span-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-3xl font-semibold tabular-nums tracking-tight">{usedPct}%</span>
            <span className="text-xs text-muted">of approved maximums, on confirmed deals</span>
          </div>
          <div className="group relative mt-4 h-3 rounded-full bg-accent-soft" title={`${inr(s.agreed)} of ${inr(approvedMax)}`}>
            <div className="h-full rounded-full bg-accent transition-all duration-300 group-hover:brightness-110" style={{ width: `${usedPct}%` }} />
          </div>
          <div className="mt-2 flex justify-between text-xs text-muted">
            <span>Agreed {inr(s.agreed)}</span>
            <span>Max {inr(approvedMax)}</span>
          </div>
          <p className="mt-4 text-xs text-muted">{s.atStandard} of {s.counts.CONFIRMED} confirmed at the standard fee. No deal can close above its maximum.</p>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <Card title="Runs, last 14 days" className="lg:col-span-3">
          <div className="pl-6">
            <ColumnChart points={s.runsPerDay.map((d) => ({ label: d.label, value: d.value }))} unit=" runs" />
          </div>
          <TableView head={["Day", "Runs"]} rows={s.runsPerDay.map((d) => [d.label, d.value])} />
        </Card>
        <Card title="Inbox & outbox" className="lg:col-span-2">
          <dl className="grid grid-cols-2 gap-4">
            {[
              ["Emails sent", s.emailsSent.toLocaleString("en-IN")],
              ["Replies read", s.repliesRead.toLocaleString("en-IN")],
              ["Read by AI + rules", `${aiPct}%`],
              ["Blocked by safety checks", s.emailsBlocked.toLocaleString("en-IN")],
            ].map(([k, v]) => (
              <div key={k} className="rounded-2xl bg-background/60 p-3 transition hover:bg-brand-soft">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}
