import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { buildInfo } from "@/server/build";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Glowleaf Outreach",
  description: "Upload a creator roster; Glowleaf invites, negotiates within limits and reports back.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const b = buildInfo();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <header className="border-b border-border bg-surface">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
            <Link href="/" className="text-lg font-semibold tracking-tight text-brand">
              Glowleaf Outreach
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">{children}</main>
        <footer className="border-t border-border text-sm text-muted">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4">
            <span>
              Build{" "}
              {b.commitUrl ? (
                <a className="font-mono underline" href={b.commitUrl}>{b.shortCommit}</a>
              ) : (
                <span className="font-mono">{b.shortCommit}</span>
              )}
            </span>
            {b.repo && <a className="underline" href={b.repo}>GitHub</a>}
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-brand">
              {b.emailTransport === "resend" ? "Live email" : "Simulation transport"}
            </span>
            {b.missingEnv.length > 0 && (
              <span className="rounded-full bg-warn-soft px-2 py-0.5 text-warn">
                Setup incomplete: {b.missingEnv.join(", ")}
              </span>
            )}
          </div>
        </footer>
      </body>
    </html>
  );
}
