import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { buildInfo } from "@/server/build";
import { env } from "@/server/env";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Glowleaf Outreach",
  description: "Upload a creator roster; Glowleaf invites every creator, negotiates within approved limits and reports back once.",
};
export const viewport: Viewport = {
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f7f6f1" }, { media: "(prefers-color-scheme: dark)", color: "#111613" }],
};

const NAV = [["/", "Upload"], ["/runs", "Runs"], ["/how-it-works", "How it works"]];

export default function RootLayout({ children }: LayoutProps<"/">) {
  const b = buildInfo();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2">Skip to content</a>
        <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight text-brand">
              <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor"><path d="M20 4c-7 0-13 4-14 11-.2 1.3-.2 2.6 0 4l1.6-1.6C9 13 12.5 9.6 17 8c-3.8 2.2-6.8 5.4-8.6 9.4 5.6.4 10.4-3.4 11.4-9.6.3-1.3.3-2.6.2-3.8Z" /></svg>
              Glowleaf Outreach
            </Link>
            <nav aria-label="Main" className="flex gap-1 text-sm">
              {NAV.map(([href, label]) => (
                <Link key={href} href={href} className="rounded-lg px-3 py-1.5 text-muted transition hover:bg-brand-soft hover:text-foreground">{label}</Link>
              ))}
            </nav>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
        <footer className="border-t border-border text-sm text-muted">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4">
            <span>
              Build{" "}
              {b.commitUrl ? <a className="font-mono underline" href={b.commitUrl}>{b.shortCommit}</a> : <span className="font-mono">{b.shortCommit}</span>}
            </span>
            {b.repo && <a className="underline" href={b.repo}>GitHub</a>}
            <a className="underline" href="/api/health">Health</a>
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-brand">{b.emailTransport === "resend" ? "Live email" : "Simulation transport"}</span>
            {env.ANTHROPIC_API_KEY ? <span className="rounded-full bg-brand-soft px-2 py-0.5 text-brand">AI reader on</span> : <span className="rounded-full bg-brand-soft px-2 py-0.5 text-brand">Rules reader</span>}
            {b.missingEnv.length > 0 && <span className="rounded-full bg-warn-soft px-2 py-0.5 text-warn">Setup incomplete: {b.missingEnv.join(", ")}</span>}
          </div>
        </footer>
      </body>
    </html>
  );
}
