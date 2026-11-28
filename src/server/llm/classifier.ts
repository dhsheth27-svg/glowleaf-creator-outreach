import type { Reading } from "@/core/reply/types";

// SPEC §10.5: the LLM reader. Implemented in Phase 5; until then (and whenever it fails) the rules reader decides.

export type ClassifierContext = {
  campaign: string;
  product: string | null;
  deliverables: string;
  postDeadline: string;
  offerOnTable: number;
  lastAsk: string;
};

export type Classifier = (stripped: string, ctx: ClassifierContext) => Promise<Reading | null>;

let override: Classifier | null = null;
export function setClassifierForTests(c: Classifier | null) {
  override = c;
}

export async function classify(stripped: string, ctx: ClassifierContext): Promise<Reading | null> {
  if (override) return override(stripped, ctx);
  return null;
}
