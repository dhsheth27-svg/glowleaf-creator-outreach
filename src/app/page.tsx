import Link from "next/link";
import { Hero } from "@/components/Hero";
import { PortfolioDashboard } from "@/components/PortfolioDashboard";
import { RecentRuns } from "@/components/RecentRuns";
import { UploadPanel } from "@/components/UploadPanel";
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
  let stats: PortfolioStats | null = null;
  try {
    stats = await portfolioStats();
  } catch {
    stats = null; // the page still works without the database
  }
  return (
    <div className="space-y-16">
      <Hero stats={stats} />

      <section id="upload" className="scroll-mt-24">
        <SectionHead eyebrow="Start" title="Upload a roster" />
        <UploadPanel simulation={env.SIMULATION_ENABLED} />
      </section>

      <section id="overview" className="scroll-mt-24">
        <SectionHead eyebrow="Dashboard" title={<>Every campaign, <span className="text-muted">at a glance</span></>}>
          <Link href="/runs" className="text-[13px] uppercase tracking-[0.1em] text-muted underline-offset-4 hover:text-foreground hover:underline">All runs →</Link>
        </SectionHead>
        {stats ? <PortfolioDashboard s={stats} /> : <Card><p className="text-sm text-muted">The dashboard appears once the database is reachable.</p></Card>}
      </section>

      <section aria-labelledby="how">
        <SectionHead eyebrow="How it works" title="Four steps, one email back" />
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="lift group rounded-3xl border border-border bg-surface p-6">
              <div className="mb-6 text-5xl font-semibold leading-none tracking-[-0.06em] text-border transition-colors duration-300 group-hover:text-accent">0{i + 1}</div>
              <div className="text-lg font-medium">{title}</div>
              <p className="mt-2 text-sm leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-6 text-sm"><Link href="/how-it-works" className="uppercase tracking-[0.1em] underline-offset-4 hover:underline">Every rule, the formats and the API →</Link></p>
      </section>

      <section>
        <SectionHead eyebrow="Recent" title="Latest runs" />
        <Card hover={false}>
          <RecentRuns />
        </Card>
      </section>
    </div>
  );
}
