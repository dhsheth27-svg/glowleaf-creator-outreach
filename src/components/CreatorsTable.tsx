"use client";

import { useMemo, useState } from "react";
import type { CreatorRow } from "@/server/runs/status";
import { Reveal } from "./motion";
import { fmtTime, inr } from "./ui";

type SortKey = "lastSeen" | "confirmRate" | "premiumPct" | "invitations" | "name";

/** Searchable, sortable creator history. Helps plan the next roster: who says yes, who pushes on fees, who to drop. */
export function CreatorsTable({ rows }: { rows: CreatorRow[] }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("lastSeen");
  const [only, setOnly] = useState<"all" | "reliable" | "pushers" | "optedOut">("all");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows
      .filter((r) => !t || r.name.toLowerCase().includes(t) || r.email.includes(t) || r.niche.toLowerCase().includes(t))
      .filter((r) => only === "all" || (only === "reliable" ? (r.confirmRate ?? 0) >= 75 : only === "pushers" ? r.countered > 0 : r.optedOut))
      .sort((a, b) => {
        if (sort === "name") return a.name.localeCompare(b.name);
        if (sort === "lastSeen") return b.lastSeen.localeCompare(a.lastSeen);
        return (b[sort] ?? -1) - (a[sort] ?? -1);
      });
  }, [rows, q, sort, only]);

  const chip = (k: typeof only, label: string) => (
    <button type="button" onClick={() => setOnly(k)} aria-pressed={only === k}
      className={`press rounded-full border px-3 py-1.5 text-xs font-medium transition ${only === k ? "border-foreground bg-brand text-background" : "border-border bg-surface-2 hover:border-foreground"}`}>{label}</button>
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="creator-search">Search creators</label>
        <input id="creator-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or niche…"
          className="min-w-[220px] flex-1 rounded-full border border-border bg-surface-2 px-4 py-2 text-sm outline-none transition focus:border-foreground" />
        {chip("all", "All")}
        {chip("reliable", "Usually says yes")}
        {chip("pushers", "Pushed above max")}
        {chip("optedOut", "Opted out")}
        <label className="ml-auto text-xs text-muted" htmlFor="creator-sort">Sort</label>
        <select id="creator-sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="rounded-full border border-border bg-surface-2 px-3 py-2 text-xs">
          <option value="lastSeen">Most recent</option>
          <option value="confirmRate">Confirm rate</option>
          <option value="premiumPct">Fee above standard</option>
          <option value="invitations">Most invited</option>
          <option value="name">Name</option>
        </select>
      </div>
      {!shown.length ? <p className="py-8 text-center text-sm text-muted">No creators match.</p> : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((r, i) => (
            <Reveal as="li" key={r.email} className="min-w-0" delay={Math.min(i, 8) * 40}>
              <div className="lift tilt h-full rounded-3xl border border-border bg-surface-2 p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-lg font-medium tracking-tight">{r.name}</div>
                    <div className="truncate text-xs text-muted">{r.niche || "—"} · {r.email}</div>
                  </div>
                  {r.optedOut ? <span className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium text-background" style={{ background: "var(--st-declined)" }}>Opted out</span>
                    : r.confirmRate != null && r.confirmRate >= 75 ? <span className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium text-background" style={{ background: "var(--st-confirmed)" }}>Reliable</span> : null}
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-2xl bg-background/60 p-2"><div className="text-lg font-semibold tabular-nums">{r.confirmRate == null ? "—" : `${r.confirmRate}%`}</div><div className="text-[11px] text-muted">confirm rate</div></div>
                  <div className="rounded-2xl bg-background/60 p-2"><div className="text-lg font-semibold tabular-nums">{r.premiumPct == null ? "—" : `${r.premiumPct > 0 ? "+" : ""}${r.premiumPct}%`}</div><div className="text-[11px] text-muted">vs standard</div></div>
                  <div className="rounded-2xl bg-background/60 p-2"><div className="text-lg font-semibold tabular-nums">{r.invitations}</div><div className="text-[11px] text-muted">invitations</div></div>
                </div>
                <div className="mt-3 flex h-1.5 gap-[2px] overflow-hidden rounded-full" aria-label={`${r.confirmed} confirmed, ${r.declined} declined, ${r.noResponse} no response, ${r.escalated} escalated`}>
                  {[[r.confirmed, "var(--st-confirmed)"], [r.escalated, "var(--st-escalated)"], [r.declined, "var(--st-declined)"], [r.noResponse, "var(--st-noresponse)"], [r.inProgress, "var(--st-progress)"]].filter(([n]) => (n as number) > 0).map(([n, c], k) => (
                    <span key={k} style={{ flexGrow: n as number, background: c as string }} />
                  ))}
                </div>
                <p className="mt-3 text-xs text-muted">
                  Standard {inr(r.standardFee)} · max {inr(r.maxFee)} · agreed {inr(r.agreedTotal)} in total{r.countered ? ` · asked above max ${r.countered}×` : ""} · last {fmtTime(r.lastSeen)}
                </p>
              </div>
            </Reveal>
          ))}
        </ul>
      )}
    </div>
  );
}
