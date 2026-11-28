import Link from "next/link";
import { RecentRuns } from "@/components/RecentRuns";
import { UploadPanel } from "@/components/UploadPanel";
import { Card } from "@/components/ui";
import { env } from "@/server/env";

export const dynamic = "force-dynamic";

const STEPS = [
  ["Upload the roster", "Your Excel file with the Creators and Invitations sheets. Every problem is listed at once; nothing is sent until the file is clean."],
  ["Creators are invited", "Each creator gets a personal email at their standard fee, with the invite ID at the start of the subject."],
  ["Replies are handled", "Fees up to the approved maximum are agreed; above it we counter once at the maximum. Exclusivity, ad rights and other new terms come to you."],
  ["You hear back once", "Within two hours you get one \"Creator outreach summary\" with a line per invitation. No one is left being chased."],
];

export default function Home() {
  return (
    <div className="space-y-10">
      <section className="max-w-3xl space-y-3">
        <p className="text-sm font-medium uppercase tracking-wider text-brand">Glowleaf · creator collaborations</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Lock a campaign&apos;s creators in a day, not nine.</h1>
        <p className="text-lg text-muted">
          Upload the roster and walk away. Every creator is invited, every reply is read, fees are agreed only within each
          creator&apos;s approved maximum, and you get one summary when everyone is accounted for.
        </p>
      </section>

      <UploadPanel simulation={env.SIMULATION_ENABLED} />

      <section aria-labelledby="how">
        <h2 id="how" className="mb-4 text-lg font-semibold">How it works in 4 steps</h2>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="rounded-2xl border border-border bg-surface p-5">
              <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft font-semibold text-brand">{i + 1}</div>
              <div className="font-medium">{title}</div>
              <p className="mt-1 text-sm text-muted">{text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm"><Link href="/how-it-works" className="font-medium text-brand underline">See every rule, the output formats and the API →</Link></p>
      </section>

      <Card title="Recent runs" actions={<Link href="/runs" className="text-sm text-brand underline">All runs</Link>}>
        <RecentRuns />
      </Card>
    </div>
  );
}
