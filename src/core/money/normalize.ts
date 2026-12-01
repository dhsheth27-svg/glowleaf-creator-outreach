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

// ---------------------------------------------------------------------------------------------
// Amounts in free text (SPEC §10.8). Lists every money-like amount; the classifier decides which one
// is the creator's proposal. Things that look like numbers but aren't fees are masked out first.
// ---------------------------------------------------------------------------------------------

export type Amount = {
  amount: number;
  raw: string;
  index: number;
  currency: "INR" | "OTHER" | "unknown";
  /** Has ₹/Rs/k/lakh/thousand etc. A bare "12" has neither. */
  explicit: boolean;
  perItem: boolean;
  plusGst: boolean;
  inclGst: boolean;
  atLeast: boolean;
  isRange: boolean;
  rangeMin: number | null;
  rangeMax: number | null;
};

const MULT: Record<string, number> = {
  k: 1e3, thousand: 1e3, thousands: 1e3, hazaar: 1e3, hazar: 1e3, hajar: 1e3,
  l: 1e5, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7,
};
const MULT_RE = "k|thousands?|hazaa?r|hajar|lakhs?|lacs?|l|crores?|cr";
const CUR_PRE = "₹|rs\\.?|inr|us\\$|usd|\\$|€|eur|£|gbp";
const CUR_POST = "rupees|rs\\.?|inr|/-|usd|dollars?|euros?|pounds?";
const NUM = "(\\d{1,3}(?:,\\d{2,3})+|\\d+)(?:\\.(\\d+))?";
const OTHER_CUR = /\$|usd|dollar|€|eur|£|gbp|pound/;
const INR_CUR = /₹|rs|inr|rupee|\/-/;

const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  ek: 1, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11,
  barah: 12, baarah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19,
  bees: 20, pachees: 25, pachchees: 25, tees: 30, chalis: 40, pachas: 50, pachaas: 50,
};
const TENS = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
const UNITS = "one|two|three|four|five|six|seven|eight|nine";
const WORD_NUM = `(?:(?:${TENS})(?:[\\s-](?:${UNITS}))?|${Object.keys(WORDS).filter((w) => !/^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)$/.test(w)).join("|")})`;

// Spans that hold numbers which are never fees.
// "may" only counts as a month after the number when a year follows ("14 maybe" is not a date).
const MONTH_NO_MAY = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const MONTH = `${MONTH_NO_MAY}|may`;
const IGNORE: RegExp[] = [
  /\b\d{4}-\d{1,2}-\d{1,2}\b/g, // ISO dates
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, // 15/12, 15/12/2026
  /\b\d{1,2}[.-]\d{1,2}[.-]\d{2,4}\b/g, // 15-12-2026
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s*(?:of\\s+)?(?:${MONTH_NO_MAY})\\b\\.?(?:,?\\s*\\d{4})?`, "g"), // 15 Dec
  /\b\d{1,2}(?:st|nd|rd|th)?\s*(?:of\s+)?may,?\s*\d{4}\b/g, // 15 May 2027
  new RegExp(`\\b(?:${MONTH})\\b\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s*\\d{4})?`, "g"), // Dec 15
  /\b\d{1,2}(?:st|nd|rd|th)\b/g, // the 20th
  /\b\d{1,2}(?::\d{2})\s*(?:am|pm)?\b|\b\d{1,2}\s*(?:am|pm)\b/g, // times
  /(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b|\b\d{10,}\b/g, // phone numbers
  /\b\d+(?:\.\d+)?\s*(?:%|percent\b)/g, // percentages
  /\b\d+(?:\.\d+)?\s*(?:k|m|mn|million|lakh|lakhs|l)?\+?\s*(?:followers?|subs|subscribers?|views?|likes?|reach|impressions?|people|audience|fans|comments?|shares?|saves?|accounts?|plays?)\b/g,
  /\b\d+(?:\.\d+)?\s*(?:k|m|mn|million|lakh|lakhs|l)?\+?\s*(?:on|across)?\s*(?:ig|insta(?:gram)?|youtube|yt|tiktok|twitter|x\.com|threads|snapchat)\b/g, // "120k on IG"
  /\b\d+\s*(?:x\s*)?-?\s*(?:reels?|stor(?:y|ies)|posts?|videos?|shorts?|carousels?|tweets?|deliverables?|brands?|days?|weeks?|months?|hours?|hrs?|mins?|minutes?|years?|yrs?|times|collabs?|campaigns?|products?|items?|pieces?|revisions?)\b/g,
  /\b(?!(?:rs|inr|usd|eur|gbp)\d)[a-z]{1,10}[-_]?\d+\b/g, // INV-001, C001
];

function mask(lower: string): string {
  let out = lower;
  for (const re of IGNORE) out = out.replace(re, (m) => " ".repeat(m.length));
  return out;
}

const toNumber = (int: string, dec: string | undefined) => Number(int.replace(/,/g, "") + (dec ? "." + dec : ""));

function decorate(lower: string, start: number, end: number, base: Omit<Amount, "perItem" | "plusGst" | "inclGst" | "atLeast" | "index" | "raw">, original: string): Amount {
  const after = lower.slice(end, end + 30);
  const before = lower.slice(Math.max(0, start - 32), start);
  return {
    ...base,
    raw: original.slice(start, end).trim(),
    index: start,
    perItem: /^\s*(?:\/|per\b|each\b|a\s+(?:reel|story|post|video)|for\s+(?:each|every)\b)/.test(after),
    plusGst: /^\s*(?:\+|plus\b|excl\.?|exclusive\s+of|excluding)\s*(?:\d{1,2}\s*%\s*)?(?:applicable\s+)?(?:g\.?\s?s\.?\s?t\b\.?|taxe?s?\b)/.test(after),
    inclGst: /^\s*(?:incl\.?|including|inclusive\s+of|with)\s*gst/.test(after),
    atLeast: /(?:at\s*least|minimum|min\.?|not\s+(?:a\s+(?:single\s+)?(?:rupee|paisa)\s+)?(?:for\s+)?less\s+than|no\s+less\s+than|nothing\s+(?:less\s+than|below|under)|(?:can'?t|cannot|won'?t)\s+go\s+(?:below|under|lower\s+than)|not\s+(?:below|under)|starting\s+(?:at|from)|kam\s+se\s+kam|kamse\s*kam)\s*$/.test(before)
      || /^\s*(?:\+(?!\s*(?:\d{1,2}\s*%\s*)?(?:applicable\s+)?(?:g\.?\s?s\.?\s?t|tax))|or\s+(?:more|above|higher)|and\s+above|\+?\s*minimum|min\b|at\s+(?:the\s+)?least|se\s+(?:kam|neeche|niche)(?:\s+mein)?\s+(?:nahi|nai|nahin|na)\b)/.test(after),
  };
}

/** Every amount in the text, in order of appearance. Never throws. */
export function extractAmounts(text: string): Amount[] {
  const original = text.replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d))).replace(/[–—]/g, "-");
  const lower = original.toLowerCase();
  let work = mask(lower);
  const found: Amount[] = [];
  const blank = (s: number, e: number) => (work = work.slice(0, s) + " ".repeat(e - s) + work.slice(e));

  // Ranges first: 12-15k, 12k-15k, between 12 and 15k, 12 to 15 thousand.
  const rangeRe = new RegExp(
    `(?<![\\w.,])(between\\s+)?(?:(${CUR_PRE})\\s*)?${NUM}\\s*(${MULT_RE})?(?![a-z])\\s*(?:-|to|and)\\s*(?:(${CUR_PRE})\\s*)?${NUM}\\s*(${MULT_RE})?(?![a-z])\\s*(${CUR_POST})?`,
    "g",
  );
  for (const m of work.matchAll(rangeRe)) {
    const [whole, between, cur1, i1, d1, m1, cur2, i2, d2, m2, post] = m;
    if (/\band\b/.test(whole) && !between) continue;
    const mult2 = m2 ? MULT[m2] : 1;
    const mult1 = m1 ? MULT[m1] : mult2;
    const lo = Math.round(toNumber(i1, d1) * mult1);
    const hi = Math.round(toNumber(i2, d2) * mult2);
    if (!(lo > 0 && hi > lo)) continue;
    const curText = `${cur1 ?? ""}${cur2 ?? ""}${post ?? ""}`;
    const start = m.index!;
    const end = start + whole.trimEnd().length;
    found.push(decorate(lower, start, end, {
      amount: lo, currency: OTHER_CUR.test(curText) ? "OTHER" : INR_CUR.test(curText) ? "INR" : "unknown",
      explicit: Boolean(curText || m1 || m2), isRange: true, rangeMin: lo, rangeMax: hi,
    }, original));
    blank(start, end);
  }

  // Single amounts: ₹12,000, Rs. 12000/-, 12k, 1.2L, 12 thousand, $200, 12000
  const singleRe = new RegExp(
    `(?<![\\w.,])(?:(${CUR_PRE})\\s*)?${NUM}(?:\\s*(${MULT_RE})(?![a-z]))?(?:\\s*(${CUR_POST}))?(?![\\w])`,
    "g",
  );
  for (const m of work.matchAll(singleRe)) {
    const [whole, cur, int, dec, mult, post] = m;
    const value = Math.round(toNumber(int, dec) * (mult ? MULT[mult] : 1));
    if (!Number.isFinite(value)) continue;
    const curText = `${cur ?? ""}${post ?? ""}`;
    const start = m.index!;
    found.push(decorate(lower, start, start + whole.trimEnd().length, {
      amount: value, currency: OTHER_CUR.test(curText) ? "OTHER" : INR_CUR.test(curText) ? "INR" : "unknown",
      explicit: Boolean(curText || mult), isRange: false, rangeMin: null, rangeMax: null,
    }, original));
  }

  // Words: twelve thousand, twelve and a half thousand, das hazaar
  const wordRe = new RegExp(`\\b(${WORD_NUM})(\\s+and\\s+a\\s+half)?\\s+(${MULT_RE})\\b(?:\\s*(${CUR_POST}))?`, "g");
  for (const m of work.matchAll(wordRe)) {
    const [whole, word, half, mult, post] = m;
    const parts = word.split(/[\s-]+/);
    const n = parts.reduce((s, p) => s + (WORDS[p] ?? 0), 0) + (half ? 0.5 : 0);
    if (!n) continue;
    found.push(decorate(lower, m.index!, m.index! + whole.length, {
      amount: Math.round(n * MULT[mult]), currency: post && OTHER_CUR.test(post) ? "OTHER" : post ? "INR" : "unknown",
      explicit: true, isRange: false, rangeMin: null, rangeMax: null,
    }, original));
  }

  return found.filter((a) => a.amount > 0).sort((a, b) => a.index - b.index);
}
