"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useInView } from "./motion";

// Small hand-built charts (no chart library). Thin marks, 2px surface gaps, recessive axes,
// a hover/focus tooltip on every mark, a legend for >= 2 series, and a table view behind a disclosure.

type Tip = { x: number; y: number; value: ReactNode; label: ReactNode } | null;

function useTip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip>(null);
  const show = (e: { clientX: number; clientY: number } | null, target: Element, value: ReactNode, label: ReactNode) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const r = target.getBoundingClientRect();
    const x = e ? e.clientX - box.left : r.left + r.width / 2 - box.left;
    const y = e ? e.clientY - box.top : r.top - box.top;
    setTip({ x, y, value, label });
  };
  const node = tip && (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-[calc(100%+10px)] whitespace-nowrap rounded-xl border border-border bg-surface-2 px-3 py-2 text-xs shadow-[var(--shadow-lift)]"
      style={{ left: tip.x, top: tip.y }}
    >
      <div className="text-sm font-semibold tabular-nums">{tip.value}</div>
      <div className="text-muted">{tip.label}</div>
    </div>
  );
  return { ref, show, hide: () => setTip(null), node };
}

export type Segment = { key: string; label: string; value: number; color: string };

/** One whole split into parts (e.g. invitations by status). Legend below, tooltip per segment. */
export function SegmentedBar({ segments, total, unit = "invitation", height = 18 }: { segments: Segment[]; total?: number; unit?: string; height?: number }) {
  const { ref, show, hide, node } = useTip();
  const { ref: viewRef, inView } = useInView<HTMLDivElement>();
  const sum = total ?? segments.reduce((s, x) => s + x.value, 0);
  const shown = segments.filter((s) => s.value > 0);
  const pct = (v: number) => (sum ? Math.round((v / sum) * 100) : 0);
  return (
    <div ref={ref} className="relative">
      {sum === 0 ? (
        <div className="rounded-full bg-brand-soft" style={{ height }} aria-label="No data yet" />
      ) : (
        <div ref={viewRef} className={`flex w-full gap-[2px] ${inView ? "grow-x" : "opacity-0"}`} style={{ height }} role="img" aria-label={shown.map((s) => `${s.label} ${s.value}`).join(", ")}>
          {shown.map((s, i) => (
            <button
              type="button"
              key={s.key}
              aria-label={`${s.label}: ${s.value} (${pct(s.value)}%)`}
              className={`h-full min-w-[6px] transition-[filter,transform] duration-150 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${i === 0 ? "rounded-l-full" : ""} ${i === shown.length - 1 ? "rounded-r-full" : ""}`}
              style={{ flexGrow: s.value, background: s.color }}
              onPointerMove={(e) => show(e, e.currentTarget, `${s.value} · ${pct(s.value)}%`, s.label)}
              onPointerLeave={hide}
              onFocus={(e) => show(null, e.currentTarget, `${s.value} · ${pct(s.value)}%`, s.label)}
              onBlur={hide}
            />
          ))}
        </div>
      )}
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
        {segments.map((s) => (
          <li key={s.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} />
            <span>{s.label}</span>
            <span className="tabular-nums text-muted">{s.value}</span>
          </li>
        ))}
        <li className="text-muted">· {sum} {unit}{sum === 1 ? "" : "s"}</li>
      </ul>
      {node}
    </div>
  );
}

/** Single-series columns over time (e.g. runs per day). The title names the series; no legend box. */
export function ColumnChart({ points, height = 140, format = (v: number) => String(v), unit = "" }: {
  points: { label: string; value: number }[];
  height?: number;
  format?: (v: number) => string;
  unit?: string;
}) {
  const { ref, show, hide, node } = useTip();
  const { ref: viewRef, inView } = useInView<HTMLDivElement>();
  const max = Math.max(1, ...points.map((p) => p.value));
  // Whole-number ticks at 0, half and top.
  const nice = max <= 2 ? 2 : max <= 4 ? 4 : max <= 10 ? 10 : Math.ceil(max / 10) * 10;
  return (
    <div ref={ref} className="relative">
      <div className="relative" style={{ height }}>
        {[0, 0.5, 1].map((f) => (
          <div key={f} className="absolute inset-x-0 border-t border-border" style={{ bottom: `${f * 100}%` }}>
            <span className="absolute -top-2.5 right-full mr-2 text-[10px] tabular-nums text-muted">{format(Math.round(nice * f))}</span>
          </div>
        ))}
        <div ref={viewRef} className="absolute inset-0 ml-0 flex items-end gap-[2px]">
          {points.map((p, i) => (
            <button
              type="button"
              key={p.label}
              className="group flex h-full flex-1 items-end justify-center focus-visible:outline-2 focus-visible:outline-accent"
              aria-label={`${p.label}: ${format(p.value)}${unit}`}
              onPointerMove={(e) => show(e, e.currentTarget, `${format(p.value)}${unit}`, p.label)}
              onPointerLeave={hide}
              onFocus={(e) => show(null, e.currentTarget, `${format(p.value)}${unit}`, p.label)}
              onBlur={hide}
            >
              <span
                className={`w-full max-w-[24px] rounded-t-[4px] bg-foreground transition-colors duration-200 group-hover:bg-accent ${inView ? "grow-y" : "scale-y-0"}`}
                style={{ height: `${(p.value / nice) * 100}%`, minHeight: p.value ? 3 : 0, "--d": `${i * 45}ms` } as CSSProperties}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2 flex gap-[2px] text-[10px] text-muted">
        {points.map((p, i) => (
          <span key={p.label} className="flex-1 text-center">{i % Math.ceil(points.length / 7) === 0 ? p.label : ""}</span>
        ))}
      </div>
      {node}
    </div>
  );
}

export type FeeRow = { id: string; label: string; standard: number; max: number; fee: number | null; status: string; color: string };

/**
 * Each creator's room to negotiate: a track from standard fee to approved maximum on one shared rupee scale,
 * with a dot at the agreed fee (or the offer on the table). Nothing can sit past the end of its track.
 */
export function FeeRanges({ rows, onPick }: { rows: FeeRow[]; onPick?: (id: string) => void }) {
  const { ref, show, hide, node } = useTip();
  const { ref: viewRef, inView } = useInView<HTMLUListElement>();
  if (!rows.length) return <p className="text-sm text-muted">No invitations yet.</p>;
  const hi = Math.max(...rows.map((r) => r.max)) * 1.05;
  const lo = Math.max(0, Math.min(...rows.map((r) => Math.min(r.standard, r.fee ?? r.standard))) * 0.85);
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
  const fmt = (n: number) => "₹" + new Intl.NumberFormat("en-IN").format(n);
  return (
    <div ref={ref} className="relative">
      <ul ref={viewRef} className="space-y-2.5">
        {rows.map((r, i) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onPick?.(r.id)}
              className="group grid w-full grid-cols-[84px_1fr] items-center gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-brand-soft focus-visible:outline-2 focus-visible:outline-accent"
              aria-label={`${r.label}: standard ${fmt(r.standard)}, maximum ${fmt(r.max)}${r.fee != null ? `, ${r.status === "CONFIRMED" ? "agreed" : "on the table"} ${fmt(r.fee)}` : ""}`}
              onPointerMove={(e) => show(e, e.currentTarget, r.fee != null ? fmt(r.fee) : "—", `${r.label} · ${fmt(r.standard)} – ${fmt(r.max)}`)}
              onPointerLeave={hide}
              onFocus={(e) => show(null, e.currentTarget, r.fee != null ? fmt(r.fee) : "—", `${r.label} · ${fmt(r.standard)} – ${fmt(r.max)}`)}
              onBlur={hide}
            >
              <span className="truncate font-mono text-xs">{r.label}</span>
              <span className="relative h-4">
                <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
                <span className={`absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-brand-soft transition-colors group-hover:bg-accent-soft ${inView ? "grow-x" : "opacity-0"}`} style={{ left: x(r.standard), width: `calc(${x(r.max)} - ${x(r.standard)})`, "--d": `${i * 50}ms` } as CSSProperties} />
                <span className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-muted" style={{ left: x(r.max) }} aria-hidden />
                {r.fee != null && (
                  <span
                    className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface transition-[scale] group-hover:scale-125 ${inView ? "slide-dot" : "opacity-0"}`}
                    style={{ left: x(r.fee), background: r.color, "--from": x(r.standard), "--d": `${300 + i * 50}ms` } as CSSProperties}
                  />
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-5 rounded-full bg-brand-soft" />standard → approved max</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-3 w-px bg-muted" />max (never crossed)</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-foreground" />agreed / on the table</span>
      </div>
      {node}
    </div>
  );
}

/** The same numbers as a table, for screen readers and anyone who prefers rows. */
export function TableView({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-4 text-xs">
      <summary className="cursor-pointer text-muted hover:text-foreground">Show as table</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left">
          <thead className="text-muted"><tr>{head.map((h) => <th key={h} className="py-1 pr-4 font-medium">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className="py-1 pr-4 tabular-nums">{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}
