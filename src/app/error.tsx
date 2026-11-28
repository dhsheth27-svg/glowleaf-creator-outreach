"use client";

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-lg rounded-2xl border border-border bg-surface p-6 text-center">
      <h1 className="text-lg font-semibold">Something went wrong on this page</h1>
      <p className="mt-2 text-sm text-muted">Your runs and emails are safe. Try again, or go back to the upload page.</p>
      <div className="mt-4 flex justify-center gap-2">
        <button type="button" onClick={reset} className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-surface">Try again</button>
        <a href="/" className="rounded-xl border border-border px-4 py-2 text-sm font-medium">Upload page</a>
      </div>
    </div>
  );
}
