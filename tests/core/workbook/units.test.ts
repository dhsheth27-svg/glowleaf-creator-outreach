import { describe, expect, it } from "vitest";
import { parseFeeCell, formatINR } from "@/core/money/normalize";
import { parseDeadline, serialToDate } from "@/core/workbook/dates";
import { normalizeHeader, normalizeSheetName } from "@/core/workbook/parse";
import { checkEmail } from "@/core/workbook/validate";

describe("parseFeeCell", () => {
  it.each([
    [10000, 10000], ["10000", 10000], ["10,000", 10000], ["1,00,000", 100000], ["₹10,000", 10000], ["₹ 10,000", 10000],
    ["Rs. 10,000/-", 10000], ["Rs 10000", 10000], ["INR 10000", 10000], ["10000.00", 10000], [" 12000 ", 12000],
  ])("%s -> %s", (input, value) => expect(parseFeeCell(input)).toEqual({ ok: true, value }));

  it.each([
    [null, "missing"], ["", "missing"], ["   ", "missing"], ["10k", "not_number"], ["ten thousand", "not_number"],
    ["10000-12000", "not_number"], ["₹", "not_number"], [0, "not_positive"], [-5000, "not_positive"], ["-5000", "not_positive"],
    [10000.5, "not_whole"], ["14,000.75", "not_whole"], [true, "not_number"],
  ])("%s -> %s", (input, reason) => expect(parseFeeCell(input)).toEqual({ ok: false, reason }));

  it("formats in Indian grouping", () => {
    expect(formatINR(10000)).toBe("₹10,000");
    expect(formatINR(120000)).toBe("₹1,20,000");
  });
});

describe("parseDeadline", () => {
  it.each([
    ["2026-12-15", "2026-12-15", false], ["2026/12/15", "2026-12-15", false], ["2026-12-15T00:00:00", "2026-12-15", false],
    ["15-12-2026", "2026-12-15", false], ["15/12/2026", "2026-12-15", false], ["15.12.26", "2026-12-15", false],
    ["05/03/2027", "2027-03-05", true], ["05/05/2027", "2027-05-05", false], ["15 Dec 2026", "2026-12-15", false],
    ["15 December 2026", "2026-12-15", false], ["15th Dec 2026", "2026-12-15", false], ["15-Dec-2026", "2026-12-15", false],
    ["December 15, 2026", "2026-12-15", false], ["Dec 15 2026", "2026-12-15", false], ["Sept 1, 2027", "2027-09-01", false],
    [46371, "2026-12-15", false], ["46371", "2026-12-15", false],
  ])("%s -> %s", (input, date, ambiguous) => expect(parseDeadline(input)).toEqual({ date, ambiguous }));

  it.each(["next Friday", "31/02/2027", "2026-13-01", "", "15 Foo 2026", "12/2026"])("rejects %s", (input) =>
    expect(parseDeadline(input)).toBeNull());

  it("handles the 1904 date system and silly serials", () => {
    expect(serialToDate(44909, true)).toBe("2026-12-15");
    expect(serialToDate(10)).toBeNull();
    expect(serialToDate(Number.NaN)).toBeNull();
  });
});

describe("names and emails", () => {
  it("normalises headers and sheet names", () => {
    expect(["Creator ID", "creator-id", "CREATOR_ID", " creator..id "].map(normalizeHeader)).toEqual(Array(4).fill("creator_id"));
    expect(normalizeSheetName(" creators ")).toBe("creators");
    expect(normalizeSheetName("INVITATIONS")).toBe("invitations");
    expect(normalizeSheetName("Creator")).not.toBe("creators");
  });

  it("checks emails pragmatically", () => {
    expect(checkEmail("riya@example.com")).toEqual({ kind: "ok", email: "riya@example.com" });
    expect(checkEmail("")).toEqual({ kind: "missing" });
    expect(checkEmail("a@x.com; b@x.com").kind).toBe("multiple");
    expect(checkEmail("a@x.com b@x.com").kind).toBe("multiple");
    for (const bad of ["riya@gmail", "riya at gmail.com", "@x.com", "riya@x.c", "riya @x.com"]) expect(checkEmail(bad).kind).toBe("invalid");
  });
});
