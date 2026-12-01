/**
 * Builds every fixture workbook in SPEC §18.1 from code, plus a .expected.json beside each.
 * Run: npm run fixtures. Tests assume "today" is 2026-11-29 (FIXTURE_TODAY).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import * as XLSX from "xlsx";

const require = createRequire(import.meta.url);
const officeCrypto = require("officecrypto-tool") as { encrypt(b: Buffer, o: { password: string }): Buffer };

const ROOT = join(import.meta.dirname, "..", "fixtures");
const CH = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const IH = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];
const D = "2027-03-31";
const MGR = "manager@example.com";
const NAMES = [
  "Riya Kapoor", "Aarav Mehta", "Ananya Iyer", "Kabir Singh", "Meera Nair", "Ishaan Rao", "Diya Sharma",
  "Vihaan Gupta", "Saanvi Joshi", "Arjun Das", "Tara Menon", "Rohan Pillai", "Kavya Reddy", "Neel Bose", "Zoya Khan",
];
const NICHES = ["Skincare", "Beauty", "Lifestyle", "Wellness", "Fashion"];

type Row = unknown[];
type Expected =
  | { valid: true; invitationCount: number; warnings?: string[]; managers?: number; deadlines?: string[]; fees?: number[][]; rows?: number[] }
  | { valid: false; errors: string[]; rows?: { code: string; row: number }[] };

const cid = (i: number) => `C${String(i).padStart(3, "0")}`;
const iid = (i: number) => `INV-${String(i).padStart(3, "0")}`;
const creator = (i: number, o: Partial<Record<string, unknown>> = {}): Row => {
  const name = NAMES[(i - 1) % NAMES.length];
  const base = {
    creator_id: cid(i), name, email: `${name.split(" ")[0].toLowerCase()}.${i}@example.com`,
    niche: NICHES[i % NICHES.length], standard_fee: 8000 + i * 1000, max_fee: 12000 + i * 1000, ...o,
  } as Record<string, unknown>;
  return CH.map((h) => base[h]);
};
const invite = (i: number, c = i, o: Partial<Record<string, unknown>> = {}): Row => {
  const base = {
    invite_id: iid(i), creator_id: cid(c), campaign: "Glow Serum Launch", deliverables: "1 Reel and 2 Stories",
    post_deadline: D, manager_email: MGR, ...o,
  } as Record<string, unknown>;
  return IH.map((h) => base[h]);
};
const range = (n: number) => Array.from({ length: n }, (_, k) => k + 1);

function book(sheets: Record<string, Row[]>, patch?: (wb: XLSX.WorkBook) => void): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  patch?.(wb);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
const std = (creators: Row[], invites: Row[], patch?: (wb: XLSX.WorkBook) => void) =>
  book({ Creators: [CH, ...creators], Invitations: [IH, ...invites] }, patch);

const out: { dir: "valid" | "invalid"; file: string; bytes: Buffer | string; expected: Expected }[] = [];
const valid = (file: string, bytes: Buffer, expected: Omit<Extract<Expected, { valid: true }>, "valid">) =>
  out.push({ dir: "valid", file, bytes, expected: { valid: true, ...expected } });
const invalid = (file: string, bytes: Buffer | string, errors: string[], rows?: { code: string; row: number }[]) =>
  out.push({ dir: "invalid", file, bytes, expected: { valid: false, errors, ...(rows ? { rows } : {}) } });

const serial = (iso: string) => (Date.parse(iso) - Date.UTC(1899, 11, 30)) / 86400000;

// ---------------- Valid ----------------
valid("01_template_example.xlsx", readFileSync(join(import.meta.dirname, "..", "docs", "Glowleaf_Input_Template.xlsx")), { invitationCount: 1, warnings: [] });
valid("02_fifteen_creators.xlsx", std(range(15).map((i) => creator(i)), range(15).map((i) => invite(i))), { invitationCount: 15, warnings: [] });
valid("03_multi_manager.xlsx",
  std(range(4).map((i) => creator(i)), range(4).map((i) => invite(i, i, { manager_email: i % 2 ? "priya@example.com" : "Neha@Example.com" }))),
  { invitationCount: 4, managers: 2 });
valid("04_multi_campaign.xlsx",
  std(range(4).map((i) => creator(i)), range(4).map((i) => invite(i, i, { campaign: i <= 2 ? "Glow Serum Launch" : "Sunscreen Summer" }))),
  { invitationCount: 4 });
valid("05_shuffled_and_extra_columns.xlsx", book({
  Creators: [["Max-Fee", "Instagram Handle", " Email ", "NAME", "Creator ID", "Standard Fee", "Niche"],
    [14000, "@riya", "riya@example.com", "Riya Kapoor", "C001", 10000, "Skincare"],
    [15000, "@aarav", "aarav@example.com", "Aarav Mehta", "C002", 11000, "Beauty"]],
  Invitations: [["Manager Email", "Post Deadline", "Invite ID", "creator-id", "Campaign", "DELIVERABLES", "Notes"],
    [MGR, D, "INV-001", "C001", "Glow Serum Launch", "1 Reel and 2 Stories", "priority"],
    [MGR, D, "INV-002", "C002", "Glow Serum Launch", "1 Reel", ""]],
}), { invitationCount: 2, warnings: ["W_EXTRA_COLUMNS"], fees: [[10000, 14000], [11000, 15000]] });
valid("06_sheet_names_case_whitespace.xlsx", book({
  Notes: [["anything"]], " creators ": [CH, creator(1)], INVITATIONS: [IH, invite(1)],
}), { invitationCount: 1, warnings: ["W_EXTRA_SHEETS"] });
valid("07_dates_as_real_dates.xlsx",
  std(range(6).map((i) => creator(i)), [
    invite(1, 1, { post_deadline: "x" }), invite(2, 2, { post_deadline: serial("2027-03-30") }), invite(3, 3, { post_deadline: "15/03/2027" }),
    invite(4, 4, { post_deadline: "05/03/2027" }), invite(5, 5, { post_deadline: "31 Mar 2027" }), invite(6, 6, { post_deadline: "March 31, 2027" }),
  ], (wb) => { wb.Sheets.Invitations.E2 = { t: "n", v: serial("2027-03-31"), z: "yyyy-mm-dd" }; }),
  { invitationCount: 6, warnings: ["W_AMBIGUOUS_DATE"], deadlines: ["2027-03-31", "2027-03-30", "2027-03-15", "2027-03-05", "2027-03-31", "2027-03-31"] });
valid("08_fees_as_text.xlsx",
  std([creator(1, { standard_fee: "₹10,000", max_fee: "Rs. 12,000/-" }), creator(2, { standard_fee: "INR 50000", max_fee: "1,00,000" }), creator(3, { standard_fee: "10000.00", max_fee: "₹ 14,000" })],
    range(3).map((i) => invite(i))),
  { invitationCount: 3, fees: [[10000, 12000], [50000, 100000], [10000, 14000]] });
valid("09_blank_rows_and_title_rows.xlsx", book({
  Creators: [["Glowleaf creator roster"], [], CH, creator(1), [], creator(2), [null, "  "], creator(3)],
  Invitations: [["Campaign: Glow Serum Launch"], ["Prepared by brand team"], IH, invite(1), [], [], invite(2), invite(3)],
}), { invitationCount: 3, rows: [4, 7, 8] });
valid("10_uninvited_creators.xlsx", std(range(3).map((i) => creator(i)), [invite(1)]), { invitationCount: 1, warnings: ["W_UNINVITED_CREATORS"] });
valid("11_with_product_column.xlsx", book({
  Creators: [CH, creator(1), creator(2)],
  Invitations: [[...IH, "product"], [...invite(1), "Vitamin C Glow Serum"], [...invite(2), "Vitamin C Glow Serum"]],
}), { invitationCount: 2 });
valid("12_same_creator_two_campaigns.xlsx",
  std([creator(1)], [invite(1, 1), invite(2, 1, { campaign: "Sunscreen Summer" })]), { invitationCount: 2 });
valid("13_standard_equals_max.xlsx", std([creator(1, { standard_fee: 10000, max_fee: 10000 })], [invite(1)]), { invitationCount: 1 });
valid("14_large_200.xlsx",
  std(range(200).map((i) => creator(i, { email: `creator${i}@example.com` })), range(200).map((i) => invite(i))), { invitationCount: 200 });
valid("15_numeric_ids.xlsx", std(
  [creator(1, { creator_id: 1 }), creator(2, { creator_id: 2 }), creator(4, { creator_id: "C004" })],
  [invite(1, 1, { creator_id: "1" }), invite(2, 2, { creator_id: 2 }), invite(3, 4, { creator_id: "c004" })],
), { invitationCount: 3 });

// ---------------- Invalid ----------------
invalid("20_missing_creators_sheet.xlsx", book({ Invitations: [IH, invite(1)] }), ["ERR_SHEET_MISSING"]);
invalid("21_missing_invitations_sheet.xlsx", book({ Creators: [CH, creator(1)] }), ["ERR_SHEET_MISSING"]);
invalid("22_both_sheets_missing.xlsx", book({ Sheet1: [CH, creator(1)] }), ["ERR_SHEET_MISSING", "ERR_SHEET_MISSING"]);
invalid("23_unknown_creator.xlsx", std([creator(1)], [invite(1), invite(2, 9)]), ["ERR_INVITE_UNKNOWN_CREATOR"], [{ code: "ERR_INVITE_UNKNOWN_CREATOR", row: 3 }]);
invalid("24_creator_no_email.xlsx", std([creator(1), creator(2, { email: "" })], [invite(1), invite(2)]), ["ERR_CREATOR_EMAIL_MISSING"], [{ code: "ERR_CREATOR_EMAIL_MISSING", row: 3 }]);
invalid("25_invitation_no_manager_email.xlsx", std([creator(1), creator(2)], [invite(1), invite(2, 2, { manager_email: " " })]), ["ERR_MANAGER_EMAIL_MISSING"], [{ code: "ERR_MANAGER_EMAIL_MISSING", row: 3 }]);
invalid("26_invalid_emails.xlsx", std([creator(1, { email: "riya.kapoor@gmail" }), creator(2, { email: "aarav at example.com" })], [invite(1), invite(2, 2, { manager_email: "manager@" })]),
  ["ERR_CREATOR_EMAIL_INVALID", "ERR_CREATOR_EMAIL_INVALID", "ERR_MANAGER_EMAIL_INVALID"]);
invalid("27_standard_above_max.xlsx", std([creator(1, { standard_fee: 15000, max_fee: 14000 })], [invite(1)]), ["ERR_STANDARD_ABOVE_MAX"], [{ code: "ERR_STANDARD_ABOVE_MAX", row: 2 }]);
invalid("28_zero_and_negative_fees.xlsx", std([creator(1, { standard_fee: 0 }), creator(2, { max_fee: -5000 })], [invite(1), invite(2)]), ["ERR_FEE_NOT_POSITIVE", "ERR_FEE_NOT_POSITIVE"]);
invalid("29_fee_not_number.xlsx", std([creator(1, { standard_fee: "10k" }), creator(2, { max_fee: "fifteen thousand" }), creator(3, { max_fee: "12000-15000" })], range(3).map((i) => invite(i))),
  ["ERR_FEE_NOT_NUMBER", "ERR_FEE_NOT_NUMBER", "ERR_FEE_NOT_NUMBER"]);
invalid("30_fee_with_paise.xlsx", std([creator(1, { standard_fee: 10000.5 }), creator(2, { max_fee: "14,000.75" })], [invite(1), invite(2)]), ["ERR_FEE_NOT_WHOLE", "ERR_FEE_NOT_WHOLE"]);
invalid("31_duplicate_invite_ids.xlsx", std([creator(1), creator(2)], [invite(1), invite(1, 2)]), ["ERR_INVITE_ID_DUPLICATE"], [{ code: "ERR_INVITE_ID_DUPLICATE", row: 3 }]);
invalid("32_duplicate_creator_ids_conflicting.xlsx", std([creator(1), creator(1, { email: "other@example.com" })], [invite(1)]), ["ERR_CREATOR_ID_DUPLICATE"], [{ code: "ERR_CREATOR_ID_DUPLICATE", row: 3 }]);
invalid("33_missing_required_column.xlsx", book({ Creators: [CH.slice(0, 5), creator(1).slice(0, 5)], Invitations: [IH, invite(1)] }), ["ERR_HEADER_MISSING_COLUMN"]);
invalid("34_headers_only_no_rows.xlsx", std([], []), ["ERR_NO_CREATOR_ROWS", "ERR_NO_INVITATION_ROWS"]);
valid("16_deadline_in_past.xlsx", std([creator(1)], [invite(1, 1, { post_deadline: "2026-10-01" })]), { invitationCount: 1, warnings: ["W_DEADLINE_PAST"] }); // DECISIONS B22
invalid("36_deadline_unparseable.xlsx", std([creator(1), creator(2)], [invite(1, 1, { post_deadline: "next Friday" }), invite(2, 2, { post_deadline: "31/02/2027" })]), ["ERR_DEADLINE_INVALID", "ERR_DEADLINE_INVALID"]);
invalid("37_missing_campaign_and_deliverables.xlsx", std([creator(1)], [invite(1, 1, { campaign: "", deliverables: null })]), ["ERR_CAMPAIGN_MISSING", "ERR_DELIVERABLES_MISSING"]);
invalid("38_formula_error_cells.xlsx", std([creator(1), creator(2)], [invite(1), invite(2)], (wb) => {
  wb.Sheets.Creators.E2 = { t: "e", v: 0x2a };
  wb.Sheets.Creators.F3 = { t: "n", v: 15000, f: "E3+5000" }; // a good formula with a cached value is fine
  wb.Sheets.Invitations.F3 = { t: "e", v: 0x17 };
}), ["ERR_CELL_FORMULA_ERROR", "ERR_CELL_FORMULA_ERROR"], [{ code: "ERR_CELL_FORMULA_ERROR", row: 2 }, { code: "ERR_CELL_FORMULA_ERROR", row: 3 }]);
invalid("39_multiple_emails_in_cell.xlsx", std([creator(1, { email: "riya@example.com, riya.k@example.com" })], [invite(1, 1, { manager_email: "a@example.com; b@example.com" })]),
  ["ERR_CREATOR_EMAIL_MULTIPLE", "ERR_MANAGER_EMAIL_MULTIPLE"]);
invalid("40_duplicate_creator_email.xlsx", std([creator(1, { email: "same@example.com" }), creator(2, { email: "SAME@example.com" })], [invite(1), invite(2)]), ["ERR_CREATOR_EMAIL_DUPLICATE"], [{ code: "ERR_CREATOR_EMAIL_DUPLICATE", row: 3 }]);
invalid("41_duplicate_invitation_same_campaign.xlsx", std([creator(1)], [invite(1), invite(2, 1, { campaign: "glow serum launch " })]), ["ERR_DUPLICATE_INVITATION"], [{ code: "ERR_DUPLICATE_INVITATION", row: 3 }]);
invalid("42_invite_id_with_brackets.xlsx", std([creator(1)], [invite(1, 1, { invite_id: "[INV-001]" })]), ["ERR_INVITE_ID_FORMAT"]);
invalid("43_creator_missing_name.xlsx", std([creator(1, { name: "" })], [invite(1)]), ["ERR_CREATOR_NAME_MISSING"]);
invalid("44_many_errors_combined.xlsx", std(
  [creator(1, { email: "" }), creator(2, { email: "bad-email" }), creator(3, { standard_fee: 20000, max_fee: 10000 }), creator(4, { max_fee: "lots" }), creator(5, { name: "" })],
  [invite(1), invite(1, 2), invite(3, 9), invite(4, 4, { manager_email: "" }), invite(5, 5, { post_deadline: "31/02/2027" }), invite(6, 3, { campaign: "" }), invite(7, 2, { invite_id: "INV[7]", campaign: "Other" })],
), ["ERR_CREATOR_EMAIL_MISSING", "ERR_CREATOR_EMAIL_INVALID", "ERR_STANDARD_ABOVE_MAX", "ERR_FEE_NOT_NUMBER", "ERR_CREATOR_NAME_MISSING",
  "ERR_INVITE_ID_DUPLICATE", "ERR_INVITE_UNKNOWN_CREATOR", "ERR_MANAGER_EMAIL_MISSING", "ERR_DEADLINE_INVALID", "ERR_CAMPAIGN_MISSING", "ERR_INVITE_ID_FORMAT"]);
invalid("45_not_excel.csv", CH.join(",") + "\nC001,Riya Kapoor,riya@example.com,Skincare,10000,14000\n", ["ERR_FILE_NOT_EXCEL"]);
invalid("46_text_renamed.xlsx", "This is just a text file with an .xlsx name.\n", ["ERR_FILE_NOT_EXCEL"]);
const good = std([creator(1)], [invite(1)]);
invalid("47_corrupt_truncated.xlsx", good.subarray(0, Math.floor(good.length * 0.6)), ["ERR_FILE_CORRUPT"]);
invalid("48_empty_zero_bytes.xlsx", Buffer.alloc(0), ["ERR_FILE_EMPTY"]);
invalid("49_too_many_rows.xlsx", std([creator(1)], range(501).map((i) => invite(i, 1, { campaign: `Campaign ${i}` }))), ["ERR_TOO_MANY_INVITATIONS"]);
invalid("50_password_protected.xlsx", officeCrypto.encrypt(good, { password: "glowleaf" }), ["ERR_FILE_PASSWORD_PROTECTED"]);

for (const dir of ["valid", "invalid"]) {
  rmSync(join(ROOT, dir), { recursive: true, force: true });
  mkdirSync(join(ROOT, dir), { recursive: true });
}
for (const f of out) {
  writeFileSync(join(ROOT, f.dir, f.file), f.bytes);
  writeFileSync(join(ROOT, f.dir, f.file.replace(/\.(xlsx|csv)$/, ".expected.json")), JSON.stringify(f.expected, null, 2) + "\n");
}
console.log(`Wrote ${out.length} fixtures to ${ROOT}`);
