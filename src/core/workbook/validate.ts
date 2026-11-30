import { parseFeeCell } from "../money/normalize";
import { parseDeadline } from "./dates";
import { issue, type Issue, type SheetName } from "./errors";
import type { CellValue, RawRow, RawSheet } from "./parse";

// SPEC §7: run every check, report every problem. Any error blocks the whole run.

export type ParseConfig = {
  maxUploadBytes: number;
  maxInvitations: number;
  allowPastDeadline: boolean;
  uninvitedCreatorNoEmail: "error" | "warning";
};

export type Creator = {
  creatorId: string; name: string; email: string; emailNorm: string; niche: string;
  standardFee: number; maxFee: number; rowNumber: number;
};

export type Invitation = {
  inviteId: string; creatorId: string; campaign: string; product: string | null; deliverables: string;
  postDeadline: string; managerEmail: string; rowNumber: number; sortOrder: number;
};

export type ParseResult = { creators: Creator[]; invitations: Invitation[]; errors: Issue[]; warnings: Issue[] };

const EMAIL = /^[^\s@,;<>()[\]]+@[^\s@,;<>()[\]]+\.[^\s@,;<>()[\]]{2,}$/;
const BAD_INVITE_ID = /[[\]\u0000-\u001f\u007f]/;
const HIGH_FEE = 1_00_00_000;

const text = (v: CellValue | undefined) =>
  v == null || typeof v === "object" ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v).trim();
const squash = (v: CellValue | undefined) => text(v).replace(/\s+/g, " ");

type EmailCheck = { kind: "ok"; email: string } | { kind: "missing" | "multiple" | "invalid" };
export function checkEmail(raw: string): EmailCheck {
  const s = raw.trim();
  if (!s) return { kind: "missing" };
  if (s.split(/[,;\s]+/).filter((p) => p.includes("@")).length > 1) return { kind: "multiple" };
  return EMAIL.test(s) ? { kind: "ok", email: s } : { kind: "invalid" };
}

export function validate(
  creatorsSheet: RawSheet | null,
  invitationsSheet: RawSheet | null,
  issues: Issue[],
  ctx: { today: string; config: ParseConfig; date1904: boolean },
): ParseResult {
  const add = (i: Issue) => issues.push(i);

  /** Value of a column in a row; `undefined` when the column is absent or the cell holds an Excel error. */
  const getter = (r: RawRow, columns: Set<string>) => (col: string) => {
    if (!columns.has(col)) return undefined;
    const v = r.cells.get(col) ?? null;
    return v !== null && typeof v === "object" ? undefined : v;
  };
  const formulaErrors = (sheet: SheetName, r: RawRow) => {
    for (const [col, v] of r.cells) {
      if (v !== null && typeof v === "object") {
        add(issue("ERR_CELL_FORMULA_ERROR", { sheet, row: r.row, column: col, value: v.error },
          `the ${col} cell shows the Excel error ${v.error}.`, `Fix the formula or type the ${col} value directly.`));
      }
    }
  };
  const email = (
    sheet: SheetName, r: RawRow, col: string, raw: CellValue | undefined,
    codes: { missing: Issue["code"] | null; invalid: Issue["code"]; multiple: Issue["code"] },
  ): string | null => {
    if (raw === undefined) return null;
    const res = checkEmail(squash(raw));
    const where = { sheet, row: r.row, column: col, value: squash(raw) };
    if (res.kind === "ok") return res.email;
    if (res.kind === "missing" && codes.missing) add(issue(codes.missing, where, `${col} is blank.`, `Fill in the ${col}.`));
    if (res.kind === "invalid") add(issue(codes.invalid, where, `"${squash(raw)}" isn't a valid email address.`, "Correct the address (for example name@gmail.com)."));
    if (res.kind === "multiple") add(issue(codes.multiple, where, `${col} holds more than one address.`, "Keep exactly one email address in the cell."));
    return null;
  };

  // ---------- Creators ----------
  const creators: Creator[] = [];
  const creatorById = new Map<string, Creator>();
  const signatureById = new Map<string, string>();
  const creatorIdByEmail = new Map<string, Creator>();
  const blankEmailRows: { r: RawRow; id: string }[] = [];
  const creatorsUsable = Boolean(creatorsSheet?.columns.has("creator_id"));

  if (creatorsSheet) {
    const sheet = "Creators" as const;
    if (creatorsSheet.rows.length === 0) {
      add(issue("ERR_NO_CREATOR_ROWS", { sheet }, "there are column headers but no creators.", "Add at least one creator below the header row."));
    }
    for (const r of creatorsSheet.rows) {
      formulaErrors(sheet, r);
      const get = getter(r, creatorsSheet.columns);
      const id = squash(get("creator_id"));
      const key = id.toLowerCase();
      const sig = [...r.cells.entries()]
        .map(([k, v]) => `${k}=${k === "email" || k === "creator_id" ? squash(v).toLowerCase() : squash(v)}`)
        .join("|");

      if (id && creatorById.has(key)) {
        const first = creatorById.get(key)!;
        if (signatureById.get(key) === sig) {
          add(issue("W_DUPLICATE_CREATOR_IDENTICAL", { sheet, row: r.row, column: "creator_id", value: id },
            `creator ${id} is listed twice with identical details; the copy was ignored.`, "No action needed, or delete the repeated row."));
          continue;
        }
        add(issue("ERR_CREATOR_ID_DUPLICATE", { sheet, row: r.row, column: "creator_id", value: id },
          `creator_id "${id}" is also used on row ${first.rowNumber} with different details.`, "Give each creator a unique creator_id, or merge the two rows."));
      }

      if (get("creator_id") !== undefined && !id) {
        add(issue("ERR_CREATOR_ID_MISSING", { sheet, row: r.row, column: "creator_id" }, "creator_id is blank.", "Fill in a unique creator_id such as C010."));
      }
      const name = text(get("name"));
      if (get("name") !== undefined && !name) {
        add(issue("ERR_CREATOR_NAME_MISSING", { sheet, row: r.row, column: "name" }, "name is blank.", "Fill in the creator's name."));
      }
      const rawEmail = get("email");
      const emailOk = email(sheet, r, "email", rawEmail, { missing: null, invalid: "ERR_CREATOR_EMAIL_INVALID", multiple: "ERR_CREATOR_EMAIL_MULTIPLE" });
      if (rawEmail !== undefined && !squash(rawEmail)) blankEmailRows.push({ r, id });

      const niche = text(get("niche"));
      if (get("niche") !== undefined && !niche) {
        add(issue("W_NICHE_MISSING", { sheet, row: r.row, column: "niche" }, "niche is blank (only used to personalise the invite).", "Optional: add the creator's niche."));
      }

      const fee = (col: "standard_fee" | "max_fee", missingCode: Issue["code"]): number | null => {
        const raw = get(col);
        if (raw === undefined) return null;
        const res = parseFeeCell(typeof raw === "boolean" ? String(raw) : raw);
        const where = { sheet, row: r.row, column: col, value: text(raw) };
        if (res.ok) {
          // The database stores fees as 32-bit integers (up to ~₹214 crore); anything near that is a typo.
          if (res.value > 1_00_00_00_000) {
            add(issue("ERR_FEE_TOO_LARGE", where, `${col} ${res.value} is above ₹1,00,00,00,000 (100 crore).`, "Check the amount; it looks like a typo."));
            return null;
          }
          if (res.value > HIGH_FEE) add(issue("W_FEE_UNUSUALLY_HIGH", where, `${col} ${res.value} is above ₹1,00,00,000.`, "Double-check the amount."));
          return res.value;
        }
        if (res.reason === "missing") add(issue(missingCode, where, `${col} is blank.`, `Fill in the ${col} in whole rupees, e.g. 10000.`));
        if (res.reason === "not_number") add(issue("ERR_FEE_NOT_NUMBER", where, `${col} "${text(raw)}" isn't a number.`, "Write the fee in whole rupees, e.g. 10000 (not 10k or words)."));
        if (res.reason === "not_positive") add(issue("ERR_FEE_NOT_POSITIVE", where, `${col} must be more than 0.`, "Enter a fee above zero."));
        if (res.reason === "not_whole") add(issue("ERR_FEE_NOT_WHOLE", where, `${col} ${text(raw)} has paise.`, "Round the fee to whole rupees."));
        return null;
      };
      const standardFee = fee("standard_fee", "ERR_STANDARD_FEE_MISSING");
      const maxFee = fee("max_fee", "ERR_MAX_FEE_MISSING");
      if (standardFee != null && maxFee != null && standardFee > maxFee) {
        add(issue("ERR_STANDARD_ABOVE_MAX", { sheet, row: r.row, column: "standard_fee", value: `${standardFee} > ${maxFee}` },
          `standard_fee (${standardFee}) is higher than max_fee (${maxFee}).`, "Make max_fee equal to or higher than standard_fee."));
      }

      const c: Creator = {
        creatorId: id, name, email: emailOk ?? "", emailNorm: (emailOk ?? "").toLowerCase(), niche,
        standardFee: standardFee ?? 0, maxFee: maxFee ?? 0, rowNumber: r.row,
      };
      if (c.emailNorm) {
        const other = creatorIdByEmail.get(c.emailNorm);
        if (other && other.creatorId.toLowerCase() !== key) {
          add(issue("ERR_CREATOR_EMAIL_DUPLICATE", { sheet, row: r.row, column: "email", value: c.email },
            `${c.email} is also the email of creator ${other.creatorId} (row ${other.rowNumber}).`, "Each creator needs their own email address."));
        } else if (!other) creatorIdByEmail.set(c.emailNorm, c);
      }
      if (id && !creatorById.has(key)) {
        creatorById.set(key, c);
        signatureById.set(key, sig);
        creators.push(c);
      }
    }
  }

  // ---------- Invitations ----------
  const invitations: Invitation[] = [];
  const invited = new Set<string>();
  if (invitationsSheet) {
    const sheet = "Invitations" as const;
    const rows = invitationsSheet.rows;
    if (rows.length === 0) {
      add(issue("ERR_NO_INVITATION_ROWS", { sheet }, "there are column headers but no invitations.", "Add at least one invitation below the header row."));
    }
    if (rows.length > ctx.config.maxInvitations) {
      add(issue("ERR_TOO_MANY_INVITATIONS", { sheet, value: rows.length },
        `there are ${rows.length} invitations; the limit is ${ctx.config.maxInvitations} per upload.`, "Split the roster into smaller files."));
    } else {
      const firstRowByInvite = new Map<string, number>();
      const firstRowByPair = new Map<string, number>();
      rows.forEach((r, index) => {
        formulaErrors(sheet, r);
        const get = getter(r, invitationsSheet.columns);
        const where = (column: string, value?: unknown) => ({ sheet, row: r.row, column, value });

        const inviteId = squash(get("invite_id"));
        if (get("invite_id") !== undefined) {
          if (!inviteId) add(issue("ERR_INVITE_ID_MISSING", where("invite_id"), "invite_id is blank.", "Fill in a unique invite_id such as INV-005."));
          else if (BAD_INVITE_ID.test(text(get("invite_id"))) || inviteId.length > 40) {
            add(issue("ERR_INVITE_ID_FORMAT", where("invite_id", inviteId), `invite_id "${inviteId}" can't contain [ ] or line breaks and must be 40 characters or fewer.`, "Use a simple ID such as INV-005."));
          } else if (firstRowByInvite.has(inviteId.toLowerCase())) {
            add(issue("ERR_INVITE_ID_DUPLICATE", where("invite_id", inviteId), `invite_id "${inviteId}" is also used on row ${firstRowByInvite.get(inviteId.toLowerCase())}.`, "Give every invitation its own invite_id."));
          } else firstRowByInvite.set(inviteId.toLowerCase(), r.row);
        }

        const creatorId = squash(get("creator_id"));
        const creator = creatorById.get(creatorId.toLowerCase());
        if (get("creator_id") !== undefined) {
          if (!creatorId) add(issue("ERR_INVITE_CREATOR_ID_MISSING", where("creator_id"), "creator_id is blank.", "Fill in the creator_id of the creator being invited."));
          else if (creatorsUsable && !creator) {
            add(issue("ERR_INVITE_UNKNOWN_CREATOR", where("creator_id", creatorId), `creator_id "${creatorId}" isn't on the Creators sheet.`, `Add ${creatorId} to the Creators sheet, or correct the creator_id.`));
          }
          if (creatorId) invited.add(creatorId.toLowerCase());
        }

        const campaign = text(get("campaign"));
        if (get("campaign") !== undefined && !campaign) add(issue("ERR_CAMPAIGN_MISSING", where("campaign"), "campaign is blank.", "Fill in the campaign name."));
        const deliverables = text(get("deliverables"));
        if (get("deliverables") !== undefined && !deliverables) add(issue("ERR_DELIVERABLES_MISSING", where("deliverables"), "deliverables is blank.", "Describe what the creator should post, e.g. 1 Reel and 2 Stories."));

        let postDeadline = "";
        const rawDeadline = get("post_deadline");
        if (rawDeadline !== undefined) {
          const shown = text(rawDeadline);
          if (rawDeadline === null || shown === "") {
            add(issue("ERR_DEADLINE_MISSING", where("post_deadline"), "post_deadline is blank.", "Fill in the posting deadline as YYYY-MM-DD, e.g. 2026-12-15."));
          } else {
            const d = parseDeadline(typeof rawDeadline === "boolean" ? shown : rawDeadline, ctx.date1904);
            if (!d) {
              add(issue("ERR_DEADLINE_INVALID", where("post_deadline", shown), `post_deadline "${shown}" isn't a date we can read.`, "Write the date as YYYY-MM-DD, e.g. 2026-12-15."));
            } else {
              postDeadline = d.date;
              if (d.date < ctx.today) {
                if (ctx.config.allowPastDeadline) add(issue("W_DEADLINE_PAST", where("post_deadline", d.date), `post_deadline ${d.date} has already passed.`, "Check the date."));
                else add(issue("ERR_DEADLINE_PAST", where("post_deadline", d.date), `post_deadline ${d.date} is in the past.`, "Set a posting deadline from today onwards."));
              } else if (d.date === ctx.today) {
                add(issue("W_DEADLINE_TODAY", where("post_deadline", d.date), "post_deadline is today.", "Check the date; creators will have very little time."));
              }
              if (d.ambiguous) add(issue("W_AMBIGUOUS_DATE", where("post_deadline", shown), `"${shown}" was read day-first as ${d.date}.`, "If you meant month-first, write the date as YYYY-MM-DD."));
            }
          }
        }

        const managerEmail = email(sheet, r, "manager_email", get("manager_email"),
          { missing: "ERR_MANAGER_EMAIL_MISSING", invalid: "ERR_MANAGER_EMAIL_INVALID", multiple: "ERR_MANAGER_EMAIL_MULTIPLE" }) ?? "";

        if (creatorId && campaign) {
          const pair = `${creatorId.toLowerCase()}|${campaign.toLowerCase()}`;
          const first = firstRowByPair.get(pair);
          if (first) {
            add(issue("ERR_DUPLICATE_INVITATION", where("campaign", campaign), `creator ${creatorId} is already invited to "${campaign}" on row ${first}.`, "Remove the repeated invitation."));
          } else firstRowByPair.set(pair, r.row);
        }
        if (creator?.emailNorm && managerEmail && creator.emailNorm === managerEmail.toLowerCase()) {
          add(issue("W_CREATOR_IS_MANAGER", where("manager_email", managerEmail), "the creator's email is the same as the manager email.", "Check that the right addresses were used."));
        }

        const productRaw = get("product");
        invitations.push({
          inviteId, creatorId: creator?.creatorId ?? creatorId, campaign, product: text(productRaw) || null,
          deliverables, postDeadline, managerEmail, rowNumber: r.row, sortOrder: index,
        });
      });
    }
  }

  // ---------- Cross-sheet checks ----------
  for (const { r, id } of blankEmailRows) {
    const isInvited = !invitationsSheet || invited.has(id.toLowerCase());
    const where = { sheet: "Creators" as const, row: r.row, column: "email" };
    if (isInvited || ctx.config.uninvitedCreatorNoEmail === "error") {
      add(issue("ERR_CREATOR_EMAIL_MISSING", where, `creator ${id || "(no id)"} has no email.`, "Fill in the creator's email address."));
    } else {
      add(issue("W_UNINVITED_CREATOR_NO_EMAIL", where, `creator ${id} has no email, but isn't invited.`, "No action needed for this upload."));
    }
  }
  if (invitationsSheet && invitations.length) {
    const uninvited = creators.filter((c) => !invited.has(c.creatorId.toLowerCase())).map((c) => c.creatorId);
    if (uninvited.length) {
      add(issue("W_UNINVITED_CREATORS", { sheet: "Creators", value: uninvited.join(", ") },
        `${uninvited.length} creator(s) aren't invited and won't be emailed: ${uninvited.join(", ")}.`, "No action needed."));
    }
  }

  const sheetOrder = (s: SheetName | null) => (s === null ? 0 : s === "Creators" ? 1 : 2);
  const sorted = issues
    .map((i, n) => ({ i, n }))
    .sort((a, b) => sheetOrder(a.i.sheet) - sheetOrder(b.i.sheet) || (a.i.row ?? 0) - (b.i.row ?? 0) || a.n - b.n)
    .map(({ i }) => i);
  return {
    creators,
    invitations,
    errors: sorted.filter((i) => i.severity === "error"),
    warnings: sorted.filter((i) => i.severity === "warning"),
  };
}
