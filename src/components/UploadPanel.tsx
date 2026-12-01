"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { IssueTable, type IssueView } from "./IssueTable";
import { btn, Card, Spinner } from "./ui";

type Failure = { message: string; errorCount: number; errors: IssueView[]; warnings: IssueView[]; emailedTo?: string[] };

export function UploadPanel({ simulation }: { simulation: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [validateOnly, setValidateOnly] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit(f: File | null = file) {
    if (!f) return input.current?.click();
    setBusy(validateOnly ? "Checking your roster…" : "Checking your roster and sending invitations…");
    setFailure(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("file", f);
      const res = await fetch(`/api/upload${validateOnly ? "?dryRun=true" : ""}`, { method: "POST", body: form });
      const body = await res.json().catch(() => null);
      if (!body) throw new Error("The server sent an unreadable response.");
      if (body.ok === false) {
        if (body.errors) setFailure(body);
        else setNotice(body.error?.message ?? "Upload failed.");
      } else if (body.status === "VALID") {
        setNotice(`Looks good: ${body.invitationCount} invitation(s) ready${body.warnings?.length ? `, ${body.warnings.length} warning(s)` : ""}. Untick "Validate only" to send.`);
      } else {
        openRun(body.runId);
        return;
      }
    } catch (err) {
      setNotice(`Upload failed: ${String(err)}`);
    }
    setBusy(null);
  }

  // Land at the top of the new run (its headline numbers), not at the scroll position of the upload panel.
  function openRun(runId: string) {
    window.scrollTo({ top: 0 });
    router.push(`/runs/${runId}`);
  }

  async function demo(scenario: "brief" | "campaign" | "broken") {
    setBusy(scenario === "broken" ? "Uploading a roster with problems…" : "Starting a demo run with scripted replies…");
    setFailure(null);
    setNotice(null);
    try {
      const res = await fetch("/api/demo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scenario }) });
      const body = await res.json();
      if (body.ok === false && body.errors) setFailure(body);
      else if (body.runId) return openRun(body.runId);
      else setNotice(body.error?.message ?? "Demo failed.");
    } catch (err) {
      setNotice(`Demo failed: ${String(err)}`);
    }
    setBusy(null);
  }

  const pick = (f: File | undefined | null) => {
    if (!f) return;
    setFile(f);
    setFailure(null);
    setNotice(null);
  };

  return (
    <div className="space-y-6">
      <Card hover={false}>
        <div
          role="button"
          tabIndex={0}
          aria-label="Choose or drop your roster workbook"
          onClick={() => input.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
          data-drag={drag ? "" : undefined}
          style={{ "--glow-bg": drag ? "var(--accent-soft)" : "var(--surface-2)" } as React.CSSProperties}
          className={`glow-border group flex cursor-pointer flex-col items-center justify-center rounded-3xl px-6 py-14 text-center transition-transform duration-200 ${drag ? "scale-[1.01]" : ""}`}
        >
          <svg aria-hidden viewBox="0 0 24 24" className={`mb-4 h-12 w-12 rounded-full bg-brand p-3 text-background transition duration-300 group-hover:-translate-y-1 group-hover:bg-accent ${drag ? "animate-bounce bg-accent" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <p key={file?.name ?? "empty"} className={`text-lg font-medium ${file ? "pop" : ""}`} style={{ "--d": "0ms" } as React.CSSProperties}>{drag ? "Let go to drop it in ✨" : file ? file.name : "Drop your roster here, or click to choose"}</p>
          <p className="mt-1 text-sm text-muted">{file ? `${(file.size / 1024).toFixed(1)} KB` : "Excel workbook (.xlsx) with Creators and Invitations sheets"}</p>
          <input ref={input} type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={validateOnly} onChange={(e) => setValidateOnly(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
            Validate only (don&apos;t email anyone)
          </label>
          <div className="flex flex-wrap gap-2">
            <a href="/api/template" className={btn.secondary} download>Download blank template</a>
            <button type="button" className={btn.primary} disabled={Boolean(busy)} onClick={() => submit()}>
              {file ? (validateOnly ? "Check roster" : "Upload and start outreach") : "Choose file"}
            </button>
          </div>
        </div>
        {busy && <div className="mt-4"><Spinner label={busy} /></div>}
        {notice && <p role="status" className="mt-4 rounded-2xl bg-accent-soft px-4 py-3 text-sm">{notice}</p>}
      </Card>

      {failure && (
        <Card hover={false} className="border-[color:var(--st-declined)]">
          <div role="alert" className="mb-4 space-y-1">
            <p className="text-2xl font-medium tracking-tight">No emails were sent to any creator.</p>
            <p className="text-sm">{failure.message}</p>
            {failure.emailedTo && failure.emailedTo.length > 0 && <p className="text-sm text-muted">We also emailed this list to {failure.emailedTo.join(", ")}.</p>}
          </div>
          <IssueTable issues={failure.errors} />
          {failure.warnings?.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium">Warnings ({failure.warnings.length}) — these don&apos;t block the upload</summary>
              <div className="mt-3"><IssueTable issues={failure.warnings} /></div>
            </details>
          )}
        </Card>
      )}

      {simulation && (
        <Card hover={false} title={<span id="demo" className="scroll-mt-28">Try it in one click</span>} actions={<span className="text-xs text-muted">Uses example.com addresses and the simulator; nobody real is emailed</span>}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <button type="button" disabled={Boolean(busy)} onClick={() => demo("brief")} className="lift tilt group rounded-3xl border border-border bg-surface-2 p-5 text-left disabled:opacity-50">
              <div className="flex items-center justify-between font-medium">The brief&apos;s example <span aria-hidden className="transition group-hover:translate-x-1">→</span></div>
              <div className="mt-1 text-sm text-muted">4 creators: a 12k ask, a decline, silence and an exclusivity question.</div>
            </button>
            <button type="button" disabled={Boolean(busy)} onClick={() => demo("campaign")} className="lift tilt group rounded-3xl border border-border bg-surface-2 p-5 text-left disabled:opacity-50">
              <div className="flex items-center justify-between font-medium">A 12-creator campaign <span aria-hidden className="transition group-hover:translate-x-1">→</span></div>
              <div className="mt-1 text-sm text-muted">Hinglish, counters, opt-outs, questions and a prompt-injection attempt.</div>
            </button>
            <button type="button" disabled={Boolean(busy)} onClick={() => demo("broken")} className="lift tilt group rounded-3xl border border-border bg-surface-2 p-5 text-left disabled:opacity-50">
              <div className="flex items-center justify-between font-medium">A roster with problems <span aria-hidden className="transition group-hover:translate-x-1">→</span></div>
              <div className="mt-1 text-sm text-muted">Missing email, unknown creator, bad fees: see every error at once.</div>
            </button>
          </div>
          <p className="mt-3 text-xs text-muted">
            Or download the sample files: <a className="underline" href="/api/sample?kind=brief">brief example</a> · <a className="underline" href="/api/sample?kind=campaign">12 creators</a> · <a className="underline" href="/api/sample?kind=broken">with problems</a>
          </p>
        </Card>
      )}
    </div>
  );
}
