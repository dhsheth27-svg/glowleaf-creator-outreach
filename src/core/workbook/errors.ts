// SPEC §7.2–7.3: the error and warning catalogue. Codes are a closed set so typos fail typecheck.
export const ERROR_CODES = [
  "ERR_NO_FILE", "ERR_FILE_EMPTY", "ERR_FILE_TOO_LARGE", "ERR_FILE_NOT_EXCEL", "ERR_FILE_CORRUPT",
  "ERR_FILE_PASSWORD_PROTECTED", "ERR_TOO_MANY_INVITATIONS",
  "ERR_SHEET_MISSING", "ERR_SHEET_EMPTY", "ERR_HEADER_MISSING_COLUMN", "ERR_HEADER_DUPLICATE_COLUMN",
  "ERR_NO_CREATOR_ROWS", "ERR_NO_INVITATION_ROWS",
  "ERR_CREATOR_ID_MISSING", "ERR_CREATOR_ID_DUPLICATE", "ERR_CREATOR_NAME_MISSING", "ERR_CREATOR_EMAIL_MISSING",
  "ERR_CREATOR_EMAIL_INVALID", "ERR_CREATOR_EMAIL_MULTIPLE", "ERR_CREATOR_EMAIL_DUPLICATE",
  "ERR_STANDARD_FEE_MISSING", "ERR_MAX_FEE_MISSING", "ERR_FEE_NOT_NUMBER", "ERR_FEE_NOT_POSITIVE",
  "ERR_FEE_NOT_WHOLE", "ERR_FEE_TOO_LARGE", "ERR_STANDARD_ABOVE_MAX",
  "ERR_INVITE_ID_MISSING", "ERR_INVITE_ID_DUPLICATE", "ERR_INVITE_ID_FORMAT", "ERR_INVITE_CREATOR_ID_MISSING",
  "ERR_INVITE_UNKNOWN_CREATOR", "ERR_CAMPAIGN_MISSING", "ERR_DELIVERABLES_MISSING", "ERR_DEADLINE_MISSING",
  "ERR_DEADLINE_INVALID", "ERR_DEADLINE_PAST", "ERR_MANAGER_EMAIL_MISSING", "ERR_MANAGER_EMAIL_INVALID",
  "ERR_MANAGER_EMAIL_MULTIPLE", "ERR_DUPLICATE_INVITATION", "ERR_CELL_FORMULA_ERROR",
] as const;

export const WARNING_CODES = [
  "W_EXTRA_SHEETS", "W_EXTRA_COLUMNS", "W_DUPLICATE_CREATOR_IDENTICAL", "W_UNINVITED_CREATOR_NO_EMAIL",
  "W_NICHE_MISSING", "W_FEE_UNUSUALLY_HIGH", "W_CREATOR_IS_MANAGER", "W_UNINVITED_CREATORS",
  "W_DEADLINE_TODAY", "W_DEADLINE_PAST", "W_AMBIGUOUS_DATE", "W_CREATOR_PREVIOUSLY_OPTED_OUT",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
export type WarningCode = (typeof WARNING_CODES)[number];
export type SheetName = "Creators" | "Invitations";

export type Issue = {
  code: ErrorCode | WarningCode;
  severity: "error" | "warning";
  sheet: SheetName | null;
  row: number | null;
  column: string | null;
  value: string | null;
  message: string;
  fix: string;
};

type Where = { sheet?: SheetName | null; row?: number | null; column?: string | null; value?: unknown };

/** Builds an issue; the "Invitations sheet, row 4:" prefix is added from `where`. */
export function issue(code: ErrorCode | WarningCode, where: Where, message: string, fix: string): Issue {
  const sheet = where.sheet ?? null;
  const row = where.row ?? null;
  const prefix = sheet ? `${sheet} sheet${row ? `, row ${row}` : ""}: ` : "";
  const raw = where.value == null || where.value === "" ? null : String(where.value);
  return {
    code,
    severity: code.startsWith("W_") ? "warning" : "error",
    sheet,
    row,
    column: where.column ?? null,
    value: raw && raw.length > 80 ? raw.slice(0, 79) + "…" : raw,
    message: prefix + message,
    fix,
  };
}
