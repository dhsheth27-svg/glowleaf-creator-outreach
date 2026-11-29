import Link from "next/link";
import type { CSSProperties } from "react";
import type { PortfolioStats } from "@/server/runs/status";
import { Bottle } from "./Bottle";
import { btn, inrCompact } from "./ui";

const HEADLINE = "Creator deals, closed in a day and never above budget.";

/** Editorial hero: headline left, promise + actions right, an oversized wordmark with the serum bottle, and a live mini-dashboard. */
export function Hero({ stats }: { stats: PortfolioStats | null }) {
  return (
    <section className="glow-border relative overflow-hidden rounded-[32px]" style={{ "--glow-bg": "var(--surface)" } as CSSProperties}>
      <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-2">
        <h1 className="max-w-xl text-4xl font-normal leading-[1.08] tracking-tight sm:text-5xl lg:text-[56px]" aria-label={HEADLINE}>
          {HEADLINE.split(" ").map((w, i) => (
            <span key={i} aria-hidden>
              <span className="word" style={{ "--i": i } as CSSProperties}>{w}</span>{" "}
            </span>
          ))}
        </h1>
        <div className="flex flex-col justify-start gap-6 lg:items-end lg:pl-10">
          <p className="pop max-w-md text-lg leading-relaxed text-muted lg:text-right" style={{ "--d": "600ms" } as CSSProperties}>
            Upload the roster and walk away. Every creator is invited, every reply is read, and you hear back once — with everyone confirmed or accounted for.
          </p>
          <div className="pop flex flex-wrap gap-3 lg:justify-end" style={{ "--d": "800ms" } as CSSProperties}>
            <Link href="#upload" className={btn.primary}>Upload a roster</Link>
            <Link href="#demo" className={btn.secondary}>Try a demo</Link>
          </div>
        </div>
      </div>

      {/* The full name always fits: sized to the width, with the still bottle tucked behind its last letters. */}
      <div className="relative flex items-end justify-between gap-6 px-4 pb-6 pt-6 sm:px-8 sm:pb-8">
        <div className="relative min-w-0">
          <Bottle className="pointer-events-none absolute bottom-[6%] left-[60%] z-0 h-[155%] w-auto rotate-[10deg] drop-shadow-[0_30px_40px_rgba(140,80,6,0.35)]" />
          <div aria-hidden className="relative z-10 select-none whitespace-nowrap pb-[0.06em] text-[clamp(60px,21vw,250px)] font-semibold leading-[0.88] tracking-[-0.07em] lg:text-[clamp(60px,16.5vw,245px)]">
            {"glowleaf".split("").map((c, i) => (
              <span key={i} className="letter" style={{ "--i": i } as CSSProperties}>{c}</span>
            ))}
          </div>
        </div>

        {stats && (
          <div className="pop lift glow-border relative z-10 hidden w-[260px] shrink-0 rounded-[28px] p-4 lg:block" style={{ "--d": "1100ms", "--glow-bg": "var(--surface-2)" } as CSSProperties}>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold tracking-tight">glowleaf<span className="text-accent">.</span></span>
              <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.12em] text-muted">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: "var(--st-confirmed)" }} /> live
              </span>
            </div>
            <div className="space-y-2.5 text-sm">
              {[
                ["Agreed", inrCompact(stats.agreed)],
                ["Kept below max", inrCompact(stats.keptBelowMax)],
                ["Confirm rate", stats.confirmRate == null ? "—" : `${stats.confirmRate}%`],
                ["Still being chased", String(stats.counts.IN_PROGRESS)],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-2 border-b border-border pb-2 last:border-0 last:pb-0">
                  <span className="text-muted">{k}</span>
                  <span className="font-semibold tabular-nums">{v}</span>
                </div>
              ))}
            </div>
            <Link href="#overview" className={`${btn.primary} mt-4 w-full py-2.5`}>Open dashboard</Link>
          </div>
        )}
      </div>
    </section>
  );
}
