import Link from "next/link";
import type { CSSProperties } from "react";
import type { PortfolioStats } from "@/server/runs/status";
import { RotatingPhrase } from "./RotatingPhrase";
import { btn, inrCompact } from "./ui";

const HEADLINE = "Creator deals, closed in a day and never above budget.";
const LEAD = "Creator deals, closed";
const PHRASES = ["in a day.", "within budget.", "without the chasing.", "in one upload."];
const SPARKLES: [string, string, string, string][] = [["8%", "-6%", "0s", "1.1"], ["47%", "-10%", "1.2s", "0.8"], ["93%", "4%", "0.6s", "1.3"], ["70%", "-14%", "2s", "0.7"]];

/** Editorial hero: headline left, promise + actions right, an oversized wordmark and a live mini-dashboard. */
export function Hero({ stats }: { stats: PortfolioStats | null }) {
  return (
    <section className="glow-border relative overflow-hidden rounded-[32px]" style={{ "--glow-bg": "var(--surface)" } as CSSProperties}>
      <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-2">
        <h1 className="max-w-xl text-4xl font-normal leading-[1.08] tracking-tight sm:text-5xl lg:text-[56px]" aria-label={HEADLINE}>
          {LEAD.split(" ").map((w, i) => (
            <span key={i} aria-hidden>
              <span className="word" style={{ "--i": i } as CSSProperties}>{w}</span>{" "}
            </span>
          ))}
          <br />
          <span className="word" style={{ "--i": 3 } as CSSProperties}>
            <RotatingPhrase phrases={PHRASES} />
          </span>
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

      {/* The full name always fits: sized to the width. */}
      <div className="relative flex items-end justify-between gap-6 px-4 pb-6 pt-6 sm:px-8 sm:pb-8">
        <div className="relative min-w-0">
          <div aria-hidden className="relative z-10 select-none whitespace-nowrap pb-[0.06em] text-[clamp(60px,21vw,250px)] font-semibold leading-[0.88] tracking-[-0.07em] lg:text-[clamp(60px,16.5vw,245px)]">
            {"glowleaf".split("").map((c, i) => (
              // Each letter hops and turns amber under the pointer (translate is separate from the entry animation's transform).
              <span key={i} className="letter cursor-default transition-[translate,color] duration-300 ease-out hover:-translate-y-[0.14em] hover:text-accent" style={{ "--i": i } as CSSProperties}>{c}</span>
            ))}
            {SPARKLES.map(([left, top, d, scale], k) => (
              <svg key={k} viewBox="0 0 24 24" className="sparkle pointer-events-none absolute h-[0.16em] w-[0.16em] text-accent" style={{ left, top, "--d": d, "--t": `${2.4 + k * 0.5}s`, scale } as CSSProperties}>
                <path fill="currentColor" d="M12 0c.6 6.2 5.8 11.4 12 12-6.2.6-11.4 5.8-12 12-.6-6.2-5.8-11.4-12-12C6.2 11.4 11.4 6.2 12 0z" />
              </svg>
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
