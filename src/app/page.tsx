import { heartbeatSoon } from "@/server/scheduler/tick";
import Link from "next/link";
import { Hero } from "@/components/Hero";
import { PortfolioDashboard } from "@/components/PortfolioDashboard";
import { RecentRuns } from "@/components/RecentRuns";
import { UploadPanel } from "@/components/UploadPanel";
import { Reveal, Ticker } from "@/components/motion";
import { Card, SectionHead } from "@/components/ui";
import { env } from "@/server/env";
import { portfolioStats, type PortfolioStats } from "@/server/runs/status";

export const dynamic = "force-dynamic";

const STEPS = [
  ["Upload the roster", "Your Excel file with Creators and Invitations. Every problem is listed at once; nothing is sent until the file is clean."],
  ["Creators are invited", "A personal email at each creator's standard fee, the invite ID at the start of every subject."],
  ["Replies are handled", "Asks up to the approved maximum are agreed; above it, one counter at the maximum. New terms come to you."],
  ["You hear back once", "One \"Creator outreach summary\", a line per invitation. Nobody is left being chased."],
];

export default async function Home() {
  heartbeatSoon();
  let stats: PortfolioStats | null = null;
  try {
    stats = await portfolioStats();
  } catch {
    stats = null; // the page still works without the database
  }
  return (
    <div className="space-y-16">
      <div className="space-y-6">
        <Hero stats={stats} />
        <Ticker items={["Upload the roster", "Every creator invited", "Every reply read", "Fees agreed within the maximum", "One counter, never more", "New terms escalated to you", "One summary, within two hours"]} />
      </div>

      <Reveal as="section" className="scroll-mt-24">
        <div id="upload" className="scroll-mt-24" />
        <SectionHead eyebrow="Step 1" title="Upload a roster" />
        <UploadPanel simulation={env.SIMULATION_ENABLED} />
      </Reveal>

      <section className="relative">
        <div id="overview" className="absolute -top-24" />
        <SectionHead eyebrow="Dashboard" title={<>Every campaign, <span className="text-muted">at a glance</span></>}>
          <Link href="/runs" className="text-[13px] uppercase tracking-[0.1em] text-muted underline-offset-4 hover:text-foreground hover:underline">All runs →</Link>
        </SectionHead>
        {stats ? <PortfolioDashboard s={stats} /> : <Card><p className="text-sm text-muted">The dashboard appears once the database is reachable.</p></Card>}
      </section>

      <section>
        <SectionHead eyebrow="How it works" title="Four steps, one email back" />
        <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([title, text], i) => (
            <Reveal as="li" key={title} delay={i * 110}>
              <div className="lift tilt group h-full rounded-3xl border border-border bg-surface p-6">
                <div className="mb-6 text-5xl font-semibold leading-none tracking-[-0.06em] text-border transition-colors duration-300 group-hover:text-accent">0{i + 1}</div>
                <div className="text-lg font-medium">{title}</div>
                <p className="mt-2 text-sm leading-relaxed text-muted">{text}</p>
              </div>
            </Reveal>
          ))}
        </ol>
        <p className="mt-6 text-sm"><Link href="/how-it-works" className="uppercase tracking-[0.1em] underline-offset-4 hover:underline">Every rule, the formats and the API →</Link></p>
      </section>

      <Reveal as="section">
        <SectionHead eyebrow="Recent" title="Latest runs" />
        <Card hover={false}>
          <RecentRuns />
        </Card>
      </Reveal>
    </div>
  );
}
