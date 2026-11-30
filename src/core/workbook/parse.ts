import * as XLSX from "xlsx";
import { issue, type Issue, type SheetName } from "./errors";
import { validate, type ParseConfig, type ParseResult } from "./validate";

// SPEC §6. Pure and deterministic: bytes in, data + every problem out. Never throws.

export type CellValue = string | number | boolean | { error: string } | null;
export type RawRow = { row: number; cells: Map<string, CellValue> };
/** A sheet whose header row was found. `columns` holds the normalised names that are present. */
export type RawSheet = { name: SheetName; columns: Set<string>; rows: RawRow[] };

export const REQUIRED_COLUMNS: Record<SheetName, string[]> = {
  Creators: ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"],
  Invitations: ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"],
};
const OPTIONAL_COLUMNS: Record<SheetName, string[]> = { Creators: [], Invitations: ["product"] };

// Common spellings of the template's headers ("E-mail", "Email ID", "Manager Email Address").
const HEADER_ALIASES: Record<string, string> = { e_mail: "email", email_id: "email", email_address: "email", manager_e_mail: "manager_email", manager_email_id: "manager_email", manager_email_address: "manager_email" };
export const normalizeHeader = (h: string) => {
  const n = h.trim().toLowerCase().replace(/[\s\-.]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
  return HEADER_ALIASES[n] ?? n;
};
export const normalizeSheetName = (n: string) => n.trim().toLowerCase().replace(/[\s_]+/g, " ");

const ERROR_TEXT: Record<number, string> = {
  0x00: "#NULL!", 0x07: "#DIV/0!", 0x0f: "#VALUE!", 0x17: "#REF!", 0x1d: "#NAME?", 0x24: "#NUM!", 0x2a: "#N/A",
};
const ERROR_LITERAL = /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!)$/i;

function readCell(ws: XLSX.WorkSheet, r: number, c: number): CellValue {
  const cell: XLSX.CellObject | undefined = ws[XLSX.utils.encode_cell({ r, c })];
  if (!cell || cell.v == null) return null;
  switch (cell.t) {
    case "e":
      return { error: ERROR_TEXT[cell.v as number] ?? "#ERROR" };
    case "n":
      return cell.v as number;
    case "b":
      return cell.v as boolean;
    case "d":
      return (cell.v as Date).toISOString().slice(0, 10);
    default: {
      const s = String(cell.v);
      return ERROR_LITERAL.test(s.trim()) ? { error: s.trim().toUpperCase() } : s;
    }
  }
}

const isBlank = (v: CellValue) => v == null || (typeof v === "string" && v.trim() === "");

function readSheet(ws: XLSX.WorkSheet, name: SheetName, issues: Issue[]): RawSheet | null {
  const range = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : null;
  const required = REQUIRED_COLUMNS[name];
  const known = new Set([...required, ...OPTIONAL_COLUMNS[name]]);
  const noHeader = () =>
    issue("ERR_SHEET_EMPTY", { sheet: name }, "no header row found in the first 10 rows.",
      `Put the column names (${required.join(", ")}) in the first row of the ${name} sheet.`);
  if (!range) return issues.push(noHeader()), null;

  // Header = first of Excel rows 1-10 holding at least 3 required column names.
  let headerRow = -1;
  for (let r = range.s.r; r <= Math.min(9, range.e.r) && headerRow < 0; r++) {
    const names = new Set<string>();
    for (let c = range.s.c; c <= range.e.c; c++) {
      const v = readCell(ws, r, c);
      if (typeof v === "string") names.add(normalizeHeader(v));
    }
    if (required.filter((n) => names.has(n)).length >= 3) headerRow = r;
  }
  if (headerRow < 0) return issues.push(noHeader()), null;

  const colIndex = new Map<string, number>();
  const extras: string[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    const v = readCell(ws, headerRow, c);
    if (isBlank(v) || typeof v === "object") continue;
    const original = String(v).trim();
    const n = normalizeHeader(original);
    if (!known.has(n)) extras.push(original);
    else if (colIndex.has(n)) {
      issues.push(issue("ERR_HEADER_DUPLICATE_COLUMN", { sheet: name, row: headerRow + 1, column: n, value: original },
        `there are two "${n}" columns.`, `Delete or rename one of the "${n}" columns.`));
    } else colIndex.set(n, c);
  }
  for (const col of required) {
    if (!colIndex.has(col)) {
      issues.push(issue("ERR_HEADER_MISSING_COLUMN", { sheet: name, row: headerRow + 1, column: col },
        `the required column "${col}" is missing.`, `Add a "${col}" column to the header row.`));
    }
  }
  if (extras.length) {
    issues.push(issue("W_EXTRA_COLUMNS", { sheet: name, row: headerRow + 1, value: extras.join(", ") },
      `extra columns were ignored: ${extras.join(", ")}.`, "No action needed."));
  }

  const rows: RawRow[] = [];
  for (let r = headerRow + 1; r <= range.e.r; r++) {
    const cells = new Map<string, CellValue>();
    for (const [col, c] of colIndex) cells.set(col, readCell(ws, r, c));
    if ([...cells.values()].some((v) => !isBlank(v))) rows.push({ row: r + 1, cells });
  }
  return { name, columns: new Set(colIndex.keys()), rows };
}

export function parseWorkbook(
  bytes: Uint8Array,
  opts: { today: string; config: ParseConfig; filename?: string },
): ParseResult {
  try {
    return parseUnsafe(bytes, opts);
  } catch (err) {
    // shortcut: should be unreachable; kept so a SheetJS edge case can never become a 500.
    const e = issue("ERR_FILE_CORRUPT", {}, `The file could not be read (${String(err).slice(0, 120)}).`,
      "Open it in Excel, save it again as .xlsx and upload that copy.");
    return { creators: [], invitations: [], errors: [e], warnings: [] };
  }
}

function parseUnsafe(bytes: Uint8Array, opts: { today: string; config: ParseConfig }): ParseResult {
  const fail = (e: Issue): ParseResult => ({ creators: [], invitations: [], errors: [e], warnings: [] });
  const resave = "Open it in Excel, save it as an Excel workbook (.xlsx) and upload that file.";

  if (bytes.length === 0) return fail(issue("ERR_FILE_EMPTY", {}, "The file is empty (0 bytes).", resave));
  if (bytes.length > opts.config.maxUploadBytes) {
    const mb = (opts.config.maxUploadBytes / 1048576).toFixed(0);
    return fail(issue("ERR_FILE_TOO_LARGE", {}, `The file is larger than the ${mb} MB limit.`,
      "Remove unused sheets, images or formatting and upload again."));
  }
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  const isOle = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
  if (!isZip && !isOle) {
    return fail(issue("ERR_FILE_NOT_EXCEL", {}, "This isn't an Excel workbook (it looks like a CSV, text, PDF or image file).",
      "Upload the roster as an .xlsx file based on the Glowleaf template."));
  }

  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(bytes, { type: "array", cellFormula: false, cellHTML: false, cellText: false, cellDates: false });
  } catch (err) {
    const msg = String(err);
    if (/password|encrypt/i.test(msg)) {
      return fail(issue("ERR_FILE_PASSWORD_PROTECTED", {}, "The workbook is password-protected, so it can't be read.",
        "In Excel, remove the password (File > Info > Protect Workbook), save, and upload again."));
    }
    return fail(issue("ERR_FILE_CORRUPT", {}, "The file looks like a spreadsheet but is damaged and can't be read.", resave));
  }
  if (!wb.SheetNames?.length) {
    return fail(issue("ERR_FILE_CORRUPT", {}, "The file looks like a spreadsheet but has no readable sheets.", resave));
  }

  const issues: Issue[] = [];
  const found: Partial<Record<SheetName, string>> = {};
  const extraSheets: string[] = [];
  for (const sn of wb.SheetNames) {
    const n = normalizeSheetName(sn);
    const target: SheetName | null = n === "creators" ? "Creators" : n === "invitations" ? "Invitations" : null;
    if (target && !found[target]) found[target] = sn;
    else extraSheets.push(sn);
  }
  if (extraSheets.length) {
    issues.push(issue("W_EXTRA_SHEETS", { value: extraSheets.join(", ") },
      `Extra sheets were ignored: ${extraSheets.join(", ")}.`, "No action needed."));
  }

  const sheets: Partial<Record<SheetName, RawSheet | null>> = {};
  for (const name of ["Creators", "Invitations"] as const) {
    const sn = found[name];
    if (!sn) {
      issues.push(issue("ERR_SHEET_MISSING", { sheet: null, value: name }, `The workbook has no "${name}" sheet.`,
        `Add a sheet named "${name}" (see the template), or rename the sheet that holds the ${name.toLowerCase()}.`));
      sheets[name] = null;
    } else sheets[name] = readSheet(wb.Sheets[sn], name, issues);
  }

  const date1904 = Boolean(wb.Workbook?.WBProps?.date1904);
  return validate(sheets.Creators ?? null, sheets.Invitations ?? null, issues, { ...opts, date1904 });
}
