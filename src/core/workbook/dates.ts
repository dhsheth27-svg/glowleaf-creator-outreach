// post_deadline parsing (SPEC §6.4). Timezone-free: everything is a plain calendar date "YYYY-MM-DD".
export type ParsedDate = { date: string; ambiguous: boolean };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function ymd(y: number, m: number, d: number): string | null {
  if (y < 1000 || m < 1 || m > 12 || d < 1) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return t.toISOString().slice(0, 10);
}

const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
const month = (s: string) => {
  const i = MONTHS.indexOf(s.slice(0, 3).toLowerCase());
  return i < 0 ? 0 : i + 1;
};

/** Excel serial -> date. 1900 system counts from 1899-12-30 (valid from serial 61, after Excel's fake 29 Feb 1900). */
export function serialToDate(serial: number, date1904 = false): string | null {
  if (!Number.isFinite(serial) || serial < (date1904 ? 0 : 61) || serial > 2958465) return null;
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(base + Math.floor(serial) * 86400000).toISOString().slice(0, 10);
}

export function parseDeadline(value: unknown, date1904 = false): ParsedDate | null {
  if (typeof value === "number") {
    const date = serialToDate(value, date1904);
    return date ? { date, ambiguous: false } : null;
  }
  if (typeof value !== "string") return null;
  const s = value.trim().replace(/\s+/g, " ");
  let m: RegExpMatchArray | null;

  // ISO, optionally with a time part: 2026-12-15, 2026/12/15, 2026-12-15T00:00:00
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/))) {
    const date = ymd(+m[1], +m[2], +m[3]);
    return date ? { date, ambiguous: false } : null;
  }
  // Day-first numeric (Indian convention): 15-12-2026, 15/12/2026, 15.12.26
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) {
    const d = +m[1], mo = +m[2];
    const date = ymd(year(m[3]), mo, d);
    return date ? { date, ambiguous: d <= 12 && mo <= 12 && d !== mo } : null;
  }
  // 15 Dec 2026, 15-Dec-2026, 15th December 2026
  if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[ -]([A-Za-z]+)\.?,?[ -](\d{2}|\d{4})$/))) {
    const date = ymd(year(m[3]), month(m[2]), +m[1]);
    return date ? { date, ambiguous: false } : null;
  }
  // December 15, 2026 / Dec 15 2026
  if ((m = s.match(/^([A-Za-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/))) {
    const date = ymd(+m[3], month(m[1]), +m[2]);
    return date ? { date, ambiguous: false } : null;
  }
  // A serial typed as text
  if (/^\d{5}$/.test(s)) return parseDeadline(Number(s), date1904);
  return null;
}
