import type { Reading } from "@/core/reply/types";
import { env } from "../env";

// SPEC §10.5: the AI reader. It only reads; plain code decides. Gemini is used when GEMINI_API_KEY is set
// (DECISIONS B11). Whenever it is missing or fails, this returns null and the rules reader decides alone.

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

export const llmProvider = (): "gemini" | null => (env.GEMINI_API_KEY ? "gemini" : null);

export async function classify(stripped: string, ctx: ClassifierContext): Promise<Reading | null> {
  if (override) return override(stripped, ctx);
  if (env.GEMINI_API_KEY) {
    const { geminiRead } = await import("./gemini");
    return geminiRead(stripped, ctx);
  }
  return null;
}
