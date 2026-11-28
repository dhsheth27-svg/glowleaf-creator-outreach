// The only place real time is read. Each run also has a virtual clock offset for demos and tests (SPEC §14.4).

let override: (() => number) | null = null;

export const realNow = () => (override ? override() : Date.now());

/** Tests: freeze or drive the wall clock. */
export function setNowForTests(fn: (() => number) | null) {
  override = fn;
}

export const nowForRun = (run: { clockOffsetSeconds: number }) => realNow() + run.clockOffsetSeconds * 1000;

/** "YYYY-MM-DD" for a moment in a timezone, e.g. today in Asia/Kolkata. */
export function dateInZone(ms: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
