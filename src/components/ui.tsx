import type { ReactNode } from "react";
import { DrawLine } from "./motion";

// Shared UI pieces. Status colours always come with a text label (SPEC §16); text stays in ink, the dot carries the colour.

export type Status = "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED" | "IN_PROGRESS";

/** Stack/legend order matches the colour-blind check: neighbours stay distinguishable. */
export const STATUS_ORDER: Status[] = ["CONFIRMED", "ESCALATED", "DECLINED", "NO_RESPONSE", "IN_PROGRESS"];

export const STATUS_STYLE: Record<Status, { label: string; color: string }> = {
  CONFIRMED: { label: "Confirmed", color: "var(--st-confirmed)" },
  ESCALATED: { label: "Escalated", color: "var(--st-escalated)" },
  DECLINED: { label: "Declined", color: "var(--st-declined)" },
  NO_RESPONSE: { label: "No response", color: "var(--st-noresponse)" },
  IN_PROGRESS: { label: "In progress", color: "var(--st-progress)" },
};

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS_STYLE[(status in STATUS_STYLE ? status : "IN_PROGRESS") as Status];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-xs font-medium">
      <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: s.color }} />
      {s.label}
    </span>
  );
}

export const inr = (n: number | null | undefined) => (n == null ? "—" : "₹" + new Intl.NumberFormat("en-IN").format(n));
export const inrCompact = (n: number) =>
  n >= 1_00_00_000 ? `₹${(n / 1_00_00_000).toFixed(1)}Cr` : n >= 1_00_000 ? `₹${(n / 1_00_000).toFixed(n >= 10_00_000 ? 0 : 1)}L` : n >= 1000 ? `₹${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `₹${n}`;

export function Card({ title, children, actions, className = "", hover = true }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; hover?: boolean }) {
  return (
    <section className={`rounded-3xl border border-border bg-surface p-6 ${hover ? "lift" : ""} ${className}`}>
      {(title || actions) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-[13px] font-medium uppercase tracking-[0.12em] text-muted">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
export const btn = {
  primary: `press shine inline-flex items-center justify-center gap-2 rounded-full bg-brand px-6 py-3 text-[13px] font-medium uppercase tracking-[0.1em] text-background transition duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0 ${focus}`,
  secondary: `press inline-flex items-center justify-center gap-2 rounded-full border border-foreground/80 px-6 py-3 text-[13px] font-medium uppercase tracking-[0.1em] transition duration-200 hover:bg-brand hover:text-background disabled:cursor-not-allowed disabled:opacity-40 ${focus}`,
  small: `press inline-flex items-center justify-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-xs font-medium transition duration-150 hover:border-foreground hover:bg-brand hover:text-background disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-surface-2 disabled:hover:text-foreground ${focus}`,
};

export function Spinner({ label = "Working…" }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-sm text-muted">
      <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
      {label}
    </span>
  );
}

/** Stat tile: label, value, optional hint. Rises on hover. */
export function Stat({ label, value, hint, accent = false }: { label: string; value: ReactNode; hint?: string; accent?: boolean }) {
  return (
    <div className={`lift tilt rounded-2xl border p-4 ${accent ? "border-transparent bg-brand text-background" : "border-border bg-surface-2"}`}>
      <div className={`text-xs ${accent ? "text-background/70" : "text-muted"}`}>{label}</div>
      <div className="mt-1.5 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
      {hint && <div className={`mt-0.5 text-xs ${accent ? "text-background/60" : "text-muted"}`}>{hint}</div>}
    </div>
  );
}

export function fmtTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function fmtDuration(ms: number) {
  const neg = ms < 0;
  const s = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const out = h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m ${String(sec).padStart(2, "0")}s`;
  return neg ? `-${out}` : out;
}

/** Section eyebrow + heading in the editorial style. */
export function SectionHead({ eyebrow, title, children }: { eyebrow: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-[13px] font-medium uppercase tracking-[0.12em] text-muted">{eyebrow}</p>
        <DrawLine className="mt-2" />
        <h2 className="mt-3 text-3xl font-normal leading-tight tracking-tight sm:text-4xl">{title}</h2>
      </div>
      {children}
    </div>
  );
}
