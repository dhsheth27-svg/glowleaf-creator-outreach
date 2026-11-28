// Fee cells from the roster (SPEC §6.4). Free-text amounts in replies (§10.8) are added in Phase 2.
export type FeeCell =
  | { ok: true; value: number }
  | { ok: false; reason: "missing" | "not_number" | "not_positive" | "not_whole" };

/** Accepts 10000, "10,000", "1,00,000", "₹10,000", "Rs. 10,000/-", "INR 10000", "10000.00". Rejects "10k", words, ranges. */
export function parseFeeCell(input: unknown): FeeCell {
  let n: number;
  if (typeof input === "number") {
    n = input;
  } else if (typeof input === "string") {
    const s = input
      .trim()
      .replace(/^(₹|rs\.?|inr)\s*/i, "")
      .replace(/\/-$/, "")
      .replace(/[,\s]/g, "");
    if (s === "") return input.trim() === "" ? { ok: false, reason: "missing" } : { ok: false, reason: "not_number" };
    if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, reason: "not_number" };
    n = Number(s);
  } else if (input == null) {
    return { ok: false, reason: "missing" };
  } else {
    return { ok: false, reason: "not_number" };
  }
  if (!Number.isFinite(n)) return { ok: false, reason: "not_number" };
  if (n <= 0) return { ok: false, reason: "not_positive" };
  if (!Number.isInteger(n)) return { ok: false, reason: "not_whole" };
  return { ok: true, value: n };
}

/** Indian grouping, e.g. 120000 -> "₹1,20,000". */
export const formatINR = (n: number) => "₹" + new Intl.NumberFormat("en-IN").format(n);
