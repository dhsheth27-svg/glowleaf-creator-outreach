import Link from "next/link";
import { RecentRuns } from "@/components/RecentRuns";
import { btn, Card } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Runs · Glowleaf Outreach" };

export default function RunsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Runs</h1>
          <p className="text-muted">Every roster you&apos;ve uploaded, newest first.</p>
        </div>
        <Link href="/" className={btn.primary}>Upload a roster</Link>
      </div>
      <Card>
        <RecentRuns limit={50} />
      </Card>
    </div>
  );
}
