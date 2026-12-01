import { notFound } from "next/navigation";
import { RunBoard } from "@/components/RunBoard";
import { env } from "@/server/env";
import { findRun, runStatus, type RunStatus } from "@/server/runs/status";
import { heartbeatSoon, lazyTick } from "@/server/scheduler/tick";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Run · Glowleaf Outreach" };

export default async function RunPage({ params }: PageProps<"/runs/[id]">) {
  heartbeatSoon();
  const { id } = await params;
  let initial: RunStatus | null = null;
  let runId = id;
  try {
    const run = await findRun(id);
    if (!run) notFound();
    runId = run.id;
    await lazyTick(run.id).catch(() => undefined);
    initial = await runStatus(run.id);
  } catch (err) {
    // notFound() throws a special error that must propagate; anything else falls back to client loading.
    if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).includes("NEXT_HTTP_ERROR_FALLBACK")) throw err;
  }
  return <RunBoard runId={runId} initial={initial} simulation={env.SIMULATION_ENABLED} />;
}
