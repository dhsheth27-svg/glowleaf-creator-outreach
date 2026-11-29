"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

// Motion helpers. Everything here is skipped for people who ask their device to reduce motion.

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** True once the element has scrolled into view (stays true). */
export function useInView<T extends Element>(margin = "0px 0px -10% 0px") {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduced() || typeof IntersectionObserver === "undefined") {
      const t = setTimeout(() => setInView(true), 0);
      return () => clearTimeout(t);
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setInView(true);
          io.disconnect();
        }
      },
      { rootMargin: margin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [margin]);
  return { ref, inView };
}

/** Fades and slides its content in when it scrolls into view. `delay` staggers siblings (ms). */
export function Reveal({ children, delay = 0, className = "", as: Tag = "div" }: { children: ReactNode; delay?: number; className?: string; as?: "div" | "section" | "li" }) {
  const { ref, inView } = useInView<HTMLDivElement>();
  return (
    <Tag ref={ref as never} className={`reveal ${className}`} data-shown={inView ? "" : undefined} style={{ "--d": `${delay}ms` } as CSSProperties}>
      {children}
    </Tag>
  );
}

const FORMATS = {
  int: (n: number) => Math.round(n).toLocaleString("en-IN"),
  pct: (n: number) => `${Math.round(n)}%`,
  min: (n: number) => `${Math.round(n)} min`,
  inr: (n: number) => "₹" + Math.round(n).toLocaleString("en-IN"),
  inrCompact: (n: number) =>
    n >= 1_00_00_000 ? `₹${(n / 1_00_00_000).toFixed(1)}Cr` : n >= 1_00_000 ? `₹${(n / 1_00_000).toFixed(n >= 10_00_000 ? 0 : 1)}L` : n >= 1000 ? `₹${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : `₹${Math.round(n)}`,
};
export type CountFormat = keyof typeof FORMATS;

/** Counts up from 0 to `value` when it comes into view, and glides to new values after that. */
export function CountUp({ value, format = "int", duration = 1100 }: { value: number | null; format?: CountFormat; duration?: number }) {
  const { ref, inView } = useInView<HTMLSpanElement>();
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (!inView || value == null) return;
    if (reduced()) {
      const t = setTimeout(() => setShown(value), 0);
      from.current = value;
      return () => clearTimeout(t);
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(a + (value - a) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, value, duration]);
  return <span ref={ref} className="tabular-nums">{value == null ? "—" : FORMATS[format](shown)}</span>;
}

/** A short burst of confetti in the brand and status colours. Fires once when `fire` turns true. */
export function Confetti({ fire }: { fire: boolean }) {
  const [pieces, setPieces] = useState<{ id: number; left: number; delay: number; color: string; rot: number; drift: number }[]>([]);
  useEffect(() => {
    if (!fire || reduced()) return;
    const colors = ["var(--accent)", "var(--st-confirmed)", "var(--st-escalated)", "var(--st-progress)", "var(--foreground)"];
    const t0 = setTimeout(() => setPieces(Array.from({ length: 70 }, (_, i) => ({
      id: i, left: Math.random() * 100, delay: Math.random() * 400, color: colors[i % colors.length], rot: Math.random() * 360, drift: (Math.random() - 0.5) * 160,
    }))), 0);
    const t = setTimeout(() => setPieces([]), 3200);
    return () => { clearTimeout(t0); clearTimeout(t); };
  }, [fire]);
  if (!pieces.length) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {pieces.map((p) => (
        <span
          key={p.id}
          className="confetti absolute top-[-12px] h-3 w-1.5 rounded-sm"
          style={{ left: `${p.left}%`, background: p.color, animationDelay: `${p.delay}ms`, "--rot": `${p.rot}deg`, "--drift": `${p.drift}px` } as CSSProperties}
        />
      ))}
    </div>
  );
}

/** Infinite, pausable ticker strip. Content is rendered twice so the loop is seamless. */
export function Ticker({ items }: { items: string[] }) {
  const row = (hidden: boolean) => (
    <div className="flex shrink-0 items-center gap-10 pr-10" aria-hidden={hidden || undefined}>
      {items.map((t, i) => (
        <span key={i} className="flex items-center gap-10 whitespace-nowrap text-sm uppercase tracking-[0.14em]">
          {t}
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-accent" />
        </span>
      ))}
    </div>
  );
  return (
    <div className="ticker group relative flex overflow-hidden border-y border-border py-4 [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]">
      <div className="ticker-track flex group-hover:[animation-play-state:paused]">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}

/** A short amber line that draws itself when scrolled into view (under section eyebrows). */
export function DrawLine({ className = "" }: { className?: string }) {
  const { ref, inView } = useInView<HTMLSpanElement>();
  return <span ref={ref} aria-hidden className={`block h-[3px] w-12 rounded-full bg-accent ${inView ? "grow-x" : "scale-x-0"} ${className}`} style={{ "--d": "150ms" } as CSSProperties} />;
}

export type ToastItem = { id: number; title: string; body?: string; icon?: string };

/** Little notes that pop up bottom-right and leave on their own. */
export function Toasts({ items }: { items: ToastItem[] }) {
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-[300px] max-w-[calc(100vw-2.5rem)] flex-col gap-2">
      {items.map((t) => (
        <div key={t.id} className="toast flex items-start gap-3 rounded-2xl border border-border bg-surface-2 p-3 shadow-[var(--shadow-lift)]">
          <span aria-hidden className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-background">
            <span className="fly absolute">{t.icon ?? "✉"}</span>
            <span className="opacity-90">{t.icon ?? "✉"}</span>
          </span>
          <div className="min-w-0">
            <div className="text-sm font-medium">{t.title}</div>
            {t.body && <div className="truncate text-xs text-muted">{t.body}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}
