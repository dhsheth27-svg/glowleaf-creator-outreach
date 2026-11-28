import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as XLSX from "xlsx";
import { eq } from "drizzle-orm";
import { setNowForTests } from "@/server/clock";
import { memoryDb, setDbForTests, type DB } from "@/server/db/client";
import { messages } from "@/server/db/schema";
import { setTransportForTests, consoleTransport } from "@/server/email/transport";
import { setClassifierForTests } from "@/server/llm/classifier";

export const FIXED_NOW = Date.UTC(2026, 10, 29, 5, 0); // 29 Nov 2026, 10:30 IST
export const FIXTURES = join(__dirname, "..", "..", "fixtures");

export async function freshDb(): Promise<DB> {
  const db = await memoryDb();
  setDbForTests(db);
  let t = FIXED_NOW;
  setNowForTests(() => (t += 1)); // strictly increasing, deterministic
  setTransportForTests(consoleTransport);
  setClassifierForTests(null);
  return db;
}

export const fixture = (path: string) => new Uint8Array(readFileSync(join(FIXTURES, path)));

const CH = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const IH = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];

/** A small valid roster: n creators (S = 10,000, M = 14,000), one invitation each. */
export function roster(n: number, opts: { manager?: (i: number) => string; email?: (i: number) => string } = {}): Uint8Array {
  const wb = XLSX.utils.book_new();
  const creators = Array.from({ length: n }, (_, k) => [`C${k + 1}`, `Creator ${k + 1}`, opts.email?.(k + 1) ?? `creator${k + 1}@example.com`, "Skincare", 10000, 14000]);
  const invites = Array.from({ length: n }, (_, k) => [`INV-00${k + 1}`, `C${k + 1}`, "Glow Serum Launch", "1 Reel and 2 Stories", "2027-01-15", opts.manager?.(k + 1) ?? "manager@example.com"]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([CH, ...creators]), "Creators");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([IH, ...invites]), "Invitations");
  return new Uint8Array(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer);
}

export async function sentTo(db: DB, runId: string) {
  return db.select().from(messages).where(eq(messages.runId, runId)).orderBy(messages.createdAt, messages.id);
}
