"use client";

import type { PortfolioStats } from "@/server/runs/status";
import { ColumnChart, SegmentedBar, TableView } from "./charts";
import { CountUp, Reveal } from "./motion";
import { Card, inr, Stat, STATUS_ORDER, STATUS_STYLE } from "./ui";

/** Everything across every run: outcomes, money, activity. */
export function PortfolioDashboard({ s }: { s: PortfolioStats }) {
  const segments = STATUS_ORDER.map((k) => ({ key: k, label: STATUS_STYLE[k].label, value: s.counts[k], color: STATUS_STYLE[k].color }));
  const approvedMax = s.agreed + s.keptBelowMax;
  const usedPct = approvedMax ? Math.round((s.agreed / approvedMax) * 100) : 0;
  const aiPct = s.repliesRead ? Math.round((s.repliesReadByAi / s.repliesRead) * 100) : 0;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[
          <Stat key="a" label="Agreed in fees" value={<CountUp value={s.agreed} format="inrCompact" />} hint={`${s.counts.CONFIRMED} creators confirmed`} accent />,
          <Stat key="b" label="Kept below approved max" value={<CountUp value={s.keptBelowMax} format="inrCompact" />} hint="money not spent" />,
          <Stat key="c" label="Confirm rate" value={<CountUp value={s.confirmRate} format="pct" />} hint="of finished invitations" />,
          <Stat key="d" label="Invitations" value={<CountUp value={s.invitations} />} hint={`${s.counts.IN_PROGRESS} still in progress`} />,
          <Stat key="e" label="Runs" value={<CountUp value={s.runs} />} hint={`${s.runsComplete} complete`} />,
          <Stat key="f" label="Time to lock" value={<CountUp value={s.avgMinutesToComplete} format="min" />} hint="average, vs ~9 days by hand" />,
        ].map((el, i) => <Reveal key={i} delay={i * 70}>{el}</Reveal>)}
      </div>

      <Reveal className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Card title="Where every invitation ended" className="lg:col-span-3">
          <SegmentedBar segments={segments} height={22} />
          <TableView head={["Status", "Invitations"]} rows={segments.map((x) => [x.label, x.value])} />
        </Card>
        <Card title="Budget used" className="lg:col-span-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-3xl font-semibold tracking-tight"><CountUp value={usedPct} format="pct" /></span>
            <span className="text-xs text-muted">of approved maximums, on confirmed deals</span>
          </div>
          <div className="group relative mt-4 h-3 rounded-full bg-accent-soft" title={`${inr(s.agreed)} of ${inr(approvedMax)}`}>
            <div className="grow-x h-full rounded-full bg-accent transition-[filter] duration-300 group-hover:brightness-110" style={{ width: `${usedPct}%`, "--d": "200ms" } as React.CSSProperties} />
          </div>
          <div className="mt-2 flex justify-between text-xs text-muted">
            <span>Agreed {inr(s.agreed)}</span>
            <span>Max {inr(approvedMax)}</span>
          </div>
          <p className="mt-4 text-xs text-muted">{s.atStandard} of {s.counts.CONFIRMED} confirmed at the standard fee. No deal can close above its maximum.</p>
        </Card>
      </Reveal>

      <Reveal className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Card title="Runs, last 14 days" className="lg:col-span-3">
          <div className="pl-6">
            <ColumnChart points={s.runsPerDay.map((d) => ({ label: d.label, value: d.value }))} unit=" runs" />
          </div>
          <TableView head={["Day", "Runs"]} rows={s.runsPerDay.map((d) => [d.label, d.value])} />
        </Card>
        <Card title="Inbox & outbox" className="lg:col-span-2">
          <dl className="grid grid-cols-2 gap-4">
            {[
              ["Emails sent", <CountUp key="1" value={s.emailsSent} />],
              ["Replies read", <CountUp key="2" value={s.repliesRead} />],
              ["Read by AI + rules", <CountUp key="3" value={aiPct} format="pct" />],
              ["Blocked by safety checks", <CountUp key="4" value={s.emailsBlocked} />],
            ].map(([k, v]) => (
              <div key={k as string} className="rounded-2xl bg-background/60 p-3 transition hover:bg-brand-soft">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </Reveal>
    </div>
  );
}
