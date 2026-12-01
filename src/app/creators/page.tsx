import { heartbeatSoon } from "@/server/scheduler/tick";
import { CreatorsTable } from "@/components/CreatorsTable";
import { Card, SectionHead } from "@/components/ui";
import { creatorsDirectory, type CreatorRow } from "@/server/runs/status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Creators · Glowleaf Outreach" };

export default async function CreatorsPage() {
  heartbeatSoon();
  let rows: CreatorRow[] = [];
  let failed = false;
  try {
    rows = await creatorsDirectory();
  } catch {
    failed = true;
  }
  return (
    <div className="space-y-8">
      <SectionHead eyebrow="Creators" title={<>Everyone you&apos;ve worked with, <span className="text-muted">and how it went</span></>} />
      <p className="-mt-4 max-w-2xl text-muted">Four campaigns a month adds up. Use this to plan the next roster: who usually says yes, who pushes above their maximum, and who asked not to be emailed.</p>
      <Card hover={false}>
        {failed ? <p className="text-sm text-muted">Creator history can&apos;t be shown right now (the database isn&apos;t reachable).</p>
          : rows.length ? <CreatorsTable rows={rows} /> : <p className="text-sm text-muted">No creators yet. Upload a roster or try a demo on the home page.</p>}
      </Card>
    </div>
  );
}
