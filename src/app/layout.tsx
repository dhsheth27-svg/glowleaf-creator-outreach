import { gmailStatus } from "@/server/email/gmail";
import type { Metadata, Viewport } from "next";
import { Geist_Mono, Outfit } from "next/font/google";
import Link from "next/link";
import { buildInfo } from "@/server/build";
import { env } from "@/server/env";
import { Backdrop } from "@/components/Backdrop";
import { PointerFX } from "@/components/PointerFX";
import { btn } from "@/components/ui";
import "./globals.css";

const outfit = Outfit({ variable: "--font-outfit", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Glowleaf Outreach",
  description: "Upload a creator roster; Glowleaf invites every creator, negotiates within approved limits and reports back once.",
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ececea" }, { media: "(prefers-color-scheme: dark)", color: "#0e0e0d" }],
};

const NAV = [["/", "Upload"], ["/runs", "Runs"], ["/creators", "Creators"], ["/#overview", "Dashboard"], ["/how-it-works", "How it works"]];

export default function RootLayout({ children }: LayoutProps<"/">) {
  const b = buildInfo();
  return (
    <html lang="en" className={`${outfit.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <Backdrop />
        <PointerFX />
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-surface focus:px-4 focus:py-2">Skip to content</a>
        <header className="sticky top-0 z-30 border-b border-border/70 bg-surface/85 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
            <Link href="/" className="text-[28px] font-semibold leading-none tracking-[-0.05em] transition hover:opacity-70" aria-label="Glowleaf Outreach home">
              glowleaf<span className="text-accent">.</span>
            </Link>
            <nav aria-label="Main" className="order-3 -mx-3 flex w-[calc(100%+1.5rem)] gap-0.5 overflow-x-auto text-[12px] uppercase tracking-[0.08em] sm:order-none sm:mx-0 sm:w-auto sm:gap-1 sm:text-[13px] sm:tracking-[0.1em]">
              {NAV.map(([href, label]) => (
                <Link key={href} href={href} className={`relative whitespace-nowrap rounded-full px-3 py-1.5 text-muted transition hover:bg-brand-soft hover:text-foreground ${label === "Dashboard" ? "hidden sm:inline" : ""}`}>{label}</Link>
              ))}
            </nav>
            <div className="flex items-center gap-3">
              <span className="hidden items-center gap-1.5 text-xs text-muted md:inline-flex">
                <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: "var(--st-confirmed)" }} /><span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: "var(--st-confirmed)" }} /></span>
                Live
              </span>
              <Link href="/#upload" className={`${btn.primary} px-5 py-2.5`}>Upload roster</Link>
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">{children}</main>
        <footer className="mt-12 border-t border-border">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div>
                <div className="text-5xl font-semibold leading-none tracking-[-0.06em] sm:text-6xl">glowleaf<span className="text-accent">.</span></div>
                <p className="mt-2 text-sm text-muted">Creator collaborations, closed in a day — never above budget.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full border border-border bg-surface px-3 py-1">
                  Build {b.commitUrl ? <a className="font-mono underline-offset-2 hover:underline" href={b.commitUrl}>{b.shortCommit}</a> : <span className="font-mono">{b.shortCommit}</span>}
                </span>
                {b.repo && <a className="rounded-full border border-border bg-surface px-3 py-1 transition hover:bg-brand hover:text-background" href={b.repo}>GitHub</a>}
                <a className="rounded-full border border-border bg-surface px-3 py-1 transition hover:bg-brand hover:text-background" href="/api/health">Health</a>
                <EmailChip mode={b.emailTransport} />
                <span className="rounded-full border border-border bg-surface px-3 py-1">{env.GEMINI_API_KEY ? "AI reader on" : "Rules reader"}</span>
                {b.missingEnv.length > 0 && <span className="rounded-full bg-warn-soft px-3 py-1 text-warn">Setup incomplete: {b.missingEnv.join(", ")}</span>}
              </div>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}

/** Footer: whether email is real (Gmail connected) or simulated; links to Settings. */
async function EmailChip({ mode }: { mode: string }) {
  const g = mode === "auto" || mode === "gmail" ? await gmailStatus() : null;
  const label = mode === "resend" ? "Live email (Resend)" : g?.connected ? `Gmail: ${g.email}` : "Simulated email";
  return <a className="rounded-full border border-border bg-surface px-3 py-1 transition hover:bg-brand hover:text-background" href="/settings">{label}</a>;
}
