import Link from "next/link";
import { listRuns } from "@/server/runs/status";
import { fmtTime, StatusBadge } from "./ui";

/** Server component: recent runs, or a friendly empty/error state. Never throws. */
export async function RecentRuns({ limit = 8 }: { limit?: number }) {
  let runs: Awaited<ReturnType<typeof listRuns>> = [];
  let failed = false;
  try {
    runs = await listRuns(limit);
  } catch {
    failed = true;
  }
  if (failed) return <p className="text-sm text-muted">Recent runs can&apos;t be shown right now (the database isn&apos;t reachable).</p>;
  if (!runs.length) return <p className="text-sm text-muted">No runs yet. Upload a roster or try a one-click demo above.</p>;
  return (
    <ul className="divide-y divide-border">
      {runs.map((r) => (
        <li key={r.runId}>
          <Link href={`/runs/${r.runId}`} className="group flex flex-wrap items-center justify-between gap-3 rounded-2xl px-2 py-4 transition hover:bg-background/70 focus-visible:outline-2 focus-visible:outline-accent sm:px-4">
            <div className="min-w-0">
              <div className="truncate text-lg font-medium tracking-tight transition group-hover:translate-x-1">{r.campaigns.join(", ") || r.filename} <span aria-hidden className="inline-block opacity-0 transition group-hover:opacity-100">→</span></div>
              <div className="text-xs text-muted">{r.filename} · {fmtTime(r.startedAt)} · {r.invitationCount} invitation{r.invitationCount === 1 ? "" : "s"}</div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED", "IN_PROGRESS"] as const).filter((k) => r.counts[k]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1"><StatusBadge status={k} /><span className="text-xs tabular-nums text-muted">{r.counts[k]}</span></span>
              ))}
              <span className={`ml-1 rounded-full px-3 py-0.5 text-xs font-medium ${r.status === "COMPLETE" ? "bg-brand text-background" : "border border-border bg-surface-2"}`}>{r.status === "COMPLETE" ? "Complete" : "Running"}</span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
