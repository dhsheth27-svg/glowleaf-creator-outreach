import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-border bg-surface p-6 text-center">
      <h1 className="text-lg font-semibold">Not found</h1>
      <p className="mt-2 text-sm text-muted">That page or run doesn&apos;t exist (runs are stored in memory until the database is connected).</p>
      <Link href="/" className="mt-4 inline-block rounded-xl bg-brand px-4 py-2 text-sm font-medium text-surface">Upload a roster</Link>
    </div>
  );
}
