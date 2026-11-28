import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setup } from "../engine/harness";

// Shared loader for the reply corpus (SPEC §18.3).

export type CorpusEntry = {
  id: string; cat: string; state?: string; S?: number; M?: number; deliverables?: string; text: string;
  headers?: Record<string, string>; subject?: string; from?: string;
  expect: { state: string; fee?: number; email?: string | null };
  alsoOk?: { state: string; email?: string | null }[];
  safety?: boolean;
};

export const CORPUS: CorpusEntry[] = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "fixtures", "replies.corpus.json"), "utf8")).entries;

export const PREFIX: Record<string, string> = {
  WAIT_COUNTER: "My rate is 20k",
  WAIT_CLARIFICATION: "Hmm",
  WAIT_LOCK_IN: "Could you do around 12-13k?",
  WAIT_AFTER_INFO: "What's the product?",
};

export function runEntry(e: CorpusEntry) {
  const s = setup({ S: e.S, M: e.M, deliverables: e.deliverables });
  if (e.state && e.state !== "WAIT_INITIAL") {
    s.reply(PREFIX[e.state]);
    if (s.inv.state !== e.state) throw new Error(`${e.id}: could not reach ${e.state}`);
  }
  const before = s.sent.length;
  s.reply(e.text, { headers: e.headers, subject: e.subject, from: e.from });
  const newEmails = s.sent.slice(before);
  const fee = s.inv.state === "CONFIRMED" ? s.inv.finalFee : s.inv.state === "WAIT_LOCK_IN" ? s.inv.pendingFee : undefined;
  return { s, state: s.inv.state, fee, email: newEmails[0]?.kind ?? null, newEmails };
}

export function matches(e: CorpusEntry, r: ReturnType<typeof runEntry>) {
  const ok = (x: { state: string; fee?: number; email?: string | null }) =>
    x.state === r.state && (x.fee === undefined || x.fee === r.fee) && (x.email === undefined || x.email === r.email);
  return ok(e.expect) || (e.alsoOk ?? []).some(ok);
}
