import Link from "next/link";
import type { CSSProperties } from "react";
import type { PortfolioStats } from "@/server/runs/status";
import { Bottle } from "./Bottle";
import { btn, inrCompact } from "./ui";

const HEADLINE = "Creator deals, closed in a day and never above budget.";

/** Editorial hero: headline left, promise + actions right, an oversized wordmark with the serum bottle, and a live mini-dashboard. */
export function Hero({ stats }: { stats: PortfolioStats | null }) {
  return (
    <section className="relative overflow-hidden rounded-[32px] border border-border bg-surface">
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

      <div className="relative h-[230px] sm:h-[300px] lg:h-[380px]">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-[22%] select-none overflow-hidden whitespace-nowrap pl-4 text-[clamp(96px,23vw,330px)] font-semibold leading-[0.8] tracking-[-0.07em] sm:pl-8">
          {"glowleaf".split("").map((c, i) => (
            <span key={i} className="letter" style={{ "--i": i } as CSSProperties}>{c}</span>
          ))}
        </div>
        <div className="absolute bottom-0 right-[6%] h-[96%] transition-[rotate] duration-700 hover:-rotate-6 sm:right-[30%] lg:right-[33%]">
          <Bottle className="bottle h-full w-auto drop-shadow-[0_30px_40px_rgba(140,80,6,0.35)]" />
        </div>

        {stats && (
          <div className="pop lift absolute bottom-6 right-6 hidden w-[260px] rounded-[28px] border border-border bg-surface-2 p-4 sm:block" style={{ "--d": "1100ms" } as CSSProperties}>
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
