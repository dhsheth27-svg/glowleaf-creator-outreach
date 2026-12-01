import { heartbeatSoon } from "@/server/scheduler/tick";
import Link from "next/link";
import { PortfolioDashboard } from "@/components/PortfolioDashboard";
import { RecentRuns } from "@/components/RecentRuns";
import { btn, Card, SectionHead } from "@/components/ui";
import { portfolioStats, type PortfolioStats } from "@/server/runs/status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Runs · Glowleaf Outreach" };

export default async function RunsPage() {
  heartbeatSoon();
  let stats: PortfolioStats | null = null;
  try {
    stats = await portfolioStats();
  } catch {
    stats = null;
  }
  return (
    <div className="space-y-12">
      <SectionHead eyebrow="Runs" title={<>Every roster, <span className="text-muted">newest first</span></>}>
        <Link href="/#upload" className={btn.primary}>Upload a roster</Link>
      </SectionHead>
      {stats && <PortfolioDashboard s={stats} />}
      <Card hover={false}>
        <RecentRuns limit={50} />
      </Card>
    </div>
  );
}
