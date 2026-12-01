import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseWorkbook } from "@/core/workbook/parse";
import type { ParseConfig } from "@/core/workbook/validate";

export const FIXTURE_TODAY = "2026-11-29";
export const DEFAULT_PARSE_CONFIG: ParseConfig = {
  maxUploadBytes: 5242880, maxInvitations: 500, allowPastDeadline: true, uninvitedCreatorNoEmail: "error",
};

const ROOT = join(__dirname, "..", "..", "..", "fixtures");
const cases = (dir: string) =>
  readdirSync(join(ROOT, dir))
    .filter((f) => f.endsWith(".expected.json"))
    .map((f) => {
      const expected = JSON.parse(readFileSync(join(ROOT, dir, f), "utf8"));
      const file = readdirSync(join(ROOT, dir)).find((x) => x !== f && x.startsWith(f.replace(".expected.json", "")))!;
      return { file, expected, bytes: new Uint8Array(readFileSync(join(ROOT, dir, file))) };
    });
const parse = (bytes: Uint8Array) => parseWorkbook(bytes, { today: FIXTURE_TODAY, config: DEFAULT_PARSE_CONFIG });

describe("valid fixtures", () => {
  it.each(cases("valid"))("$file", ({ bytes, expected }) => {
    const r = parse(bytes);
    expect(r.errors).toEqual([]);
    expect(r.invitations).toHaveLength(expected.invitationCount);
    const warningCodes = r.warnings.map((w) => w.code);
    if (expected.warnings?.length === 0) expect(warningCodes).toEqual([]);
    for (const w of expected.warnings ?? []) expect(warningCodes).toContain(w);
    if (expected.managers) expect(new Set(r.invitations.map((i) => i.managerEmail.toLowerCase())).size).toBe(expected.managers);
    if (expected.deadlines) expect(r.invitations.map((i) => i.postDeadline)).toEqual(expected.deadlines);
    if (expected.fees) expect(r.creators.map((c) => [c.standardFee, c.maxFee])).toEqual(expected.fees);
    if (expected.rows) expect(r.invitations.map((i) => i.rowNumber)).toEqual(expected.rows);
    // Every invitation points at a creator on the sheet, in file order.
    const ids = new Set(r.creators.map((c) => c.creatorId.toLowerCase()));
    for (const inv of r.invitations) expect(ids.has(inv.creatorId.toLowerCase())).toBe(true);
    expect(r.invitations.map((i) => i.sortOrder)).toEqual(r.invitations.map((_, k) => k));
  });
});

describe("invalid fixtures", () => {
  it.each(cases("invalid"))("$file", ({ bytes, expected }) => {
    const r = parse(bytes);
    const codes = r.errors.map((e) => e.code).sort();
    expect(codes).toEqual([...expected.errors].sort());
    for (const { code, row } of expected.rows ?? []) {
      expect(r.errors.some((e) => e.code === code && e.row === row)).toBe(true);
    }
    for (const e of r.errors) {
      expect(e.message.length).toBeGreaterThan(5);
      expect(e.fix.length).toBeGreaterThan(5);
    }
  });
});

describe("template example", () => {
  it("reads the provided template exactly", () => {
    const r = parse(new Uint8Array(readFileSync(join(ROOT, "valid", "01_template_example.xlsx"))));
    expect(r.creators).toEqual([
      { creatorId: "C001", name: "Riya Kapoor", email: "riya.kapoor@example.com", emailNorm: "riya.kapoor@example.com",
        niche: "Skincare", standardFee: 10000, maxFee: 14000, rowNumber: 2 },
    ]);
    expect(r.invitations).toEqual([
      { inviteId: "INV-001", creatorId: "C001", campaign: "Glow Serum Launch", product: null, deliverables: "1 Reel and 2 Stories",
        postDeadline: "2026-12-15", managerEmail: "manager@example.com", rowNumber: 2, sortOrder: 0 },
    ]);
  });

  it("the template still runs after its deadline (2026-12-15) has passed: a warning by default, an error only if ALLOW_PAST_DEADLINE is off", () => {
    const bytes = new Uint8Array(readFileSync(join(ROOT, "valid", "01_template_example.xlsx")));
    const allowed = parseWorkbook(bytes, { today: "2027-03-01", config: DEFAULT_PARSE_CONFIG });
    expect(allowed.errors).toEqual([]);
    expect(allowed.warnings.map((w) => w.code)).toEqual(["W_DEADLINE_PAST"]);
    const strict = parseWorkbook(bytes, { today: "2026-12-16", config: { ...DEFAULT_PARSE_CONFIG, allowPastDeadline: false } });
    expect(strict.errors.map((e) => e.code)).toEqual(["ERR_DEADLINE_PAST"]);
    const today = parseWorkbook(bytes, { today: "2026-12-15", config: DEFAULT_PARSE_CONFIG });
    expect(today.warnings.map((w) => w.code)).toEqual(["W_DEADLINE_TODAY"]);
  });

  it("explains a problem in plain English with the sheet and row", () => {
    const r = parse(new Uint8Array(readFileSync(join(ROOT, "invalid", "23_unknown_creator.xlsx"))));
    expect(r.errors[0]).toMatchObject({
      sheet: "Invitations", row: 3, column: "creator_id", value: "C009",
      message: 'Invitations sheet, row 3: creator_id "C009" isn\'t on the Creators sheet.',
      fix: "Add C009 to the Creators sheet, or correct the creator_id.",
    });
  });
});

describe("robustness", () => {
  it("never throws on random bytes", () => {
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let n = 0; n < 200; n++) {
      const bytes = new Uint8Array(Math.floor(rand() * 2000));
      for (let k = 0; k < bytes.length; k++) bytes[k] = Math.floor(rand() * 256);
      if (n % 3 === 0 && bytes.length > 4) bytes.set([0x50, 0x4b, 0x03, 0x04]); // fake ZIP header
      if (n % 3 === 1 && bytes.length > 4) bytes.set([0xd0, 0xcf, 0x11, 0xe0]); // fake OLE header
      const r = parse(bytes);
      expect(r.errors.length).toBeGreaterThan(0);
    }
  });

  it("rejects files over the size limit", () => {
    const r = parseWorkbook(new Uint8Array(11), { today: FIXTURE_TODAY, config: { ...DEFAULT_PARSE_CONFIG, maxUploadBytes: 10 } });
    expect(r.errors.map((e) => e.code)).toEqual(["ERR_FILE_TOO_LARGE"]);
  });
});
