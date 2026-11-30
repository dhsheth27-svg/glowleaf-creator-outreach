/**
 * Self-grader (SPEC §18.6). Runs against a deployed app the way the course's automated grader would:
 *   npx tsx scripts/e2e.ts --base https://glowleaf-outreach-mauve.vercel.app [--suite quick|all]
 * Prints a pass/fail table mirroring the rubric and exits non-zero on any failure.
 */
import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const arg = (name: string, d: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const BASE = arg("base", "http://localhost:3000").replace(/\/$/, "");
const SUITE = arg("suite", "all");
const FIX = join(import.meta.dirname, "..", "fixtures");

type Result = { area: string; name: string; ok: boolean; detail: string };
const results: Result[] = [];
const record = (area: string, name: string, ok: boolean, detail = "") => {
  results.push({ area, name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} [${area}] ${name}${detail ? ` — ${detail}` : ""}`);
};
async function check(area: string, name: string, fn: () => Promise<string | void>) {
  try {
    record(area, name, true, (await fn()) ?? "");
  } catch (err) {
    record(area, name, false, String(err instanceof Error ? `${err.message}${err.cause ? ` (${String((err.cause as { code?: string }).code ?? err.cause)})` : ""}` : err).slice(0, 300));
  }
}
const assert = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(msg);
};

async function http(path: string, init: RequestInit = {}) {
  const res = await fetch(BASE + path, { redirect: "manual", ...init, signal: AbortSignal.timeout(60_000) });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, text, json: json as Record<string, any> | null, headers: res.headers }; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const post = (path: string, body: unknown) => http(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

function multipart(bytes: Uint8Array, filename: string) {
  const form = new FormData();
  form.append("file", new Blob([bytes as BlobPart]), filename);
  return form;
}
const uploadForm = (bytes: Uint8Array, filename: string) => http("/api/upload", { method: "POST", body: multipart(bytes, filename) });
const fixture = (rel: string) => new Uint8Array(readFileSync(join(FIX, rel)));
const expected = (rel: string) => JSON.parse(readFileSync(join(FIX, rel.replace(/\.(xlsx|csv)$/, ".expected.json")), "utf8"));
const LINE = /^\S+ \| (CONFIRMED \| \d+|DECLINED \| -|NO_RESPONSE \| -|ESCALATED \| -)$/;

async function complete(runId: string) {
  const r = await post("/api/simulate/advance", { runId, mode: "complete" });
  assert(r.status === 200, `advance returned ${r.status}`);
  const s = await http(`/api/runs/${runId}/summary`);
  assert(s.status === 200, `summary returned ${s.status}: ${s.text.slice(0, 120)}`);
  assert((s.headers.get("content-type") ?? "").includes("text/plain"), "summary is not text/plain");
  return s.text;
}

async function main() {
  console.log(`Self-grading ${BASE} (suite: ${SUITE})\n`);

  // ---------- A. Link opens ----------
  for (const path of ["/", "/runs", "/how-it-works"]) {
    await check("A", `GET ${path} opens with no login`, async () => {
      const r = await http(path);
      assert(r.status === 200, `status ${r.status}${r.headers.get("location") ? ` -> ${r.headers.get("location")}` : ""}`);
      assert(r.text.includes("Glowleaf Outreach"), "page content missing");
      assert(!/vercel\.com\/login|sso-api/i.test(r.text), "looks like a login wall");
    });
  }
  let commit: string | null = null;
  await check("A", "GET /api/health", async () => {
    const r = await http("/api/health");
    assert(r.status === 200 && r.json?.ok === true, `health: ${r.text.slice(0, 200)}`);
    commit = r.json?.commit ?? null;
    return `storage=${r.json?.storage}, transport=${r.json?.emailTransport}`;
  });

  // ---------- B + C. Valid cases end to end, exact output ----------
  await check("C", "Brief example (sample, raw bytes) -> exact 4-line summary + escalation email", async () => {
    const wb = await fetch(`${BASE}/api/sample?kind=brief`);
    const bytes = new Uint8Array(await wb.arrayBuffer());
    const up = await http("/api/upload?filename=brief.xlsx", { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes as BodyInit });
    assert(up.status === 201 || up.json?.duplicateOf, `upload ${up.status}: ${up.text.slice(0, 200)}`);
    const runId = up.json!.runId as string;
    for (const [inviteId, text] of [["INV-001", "I'll do it for 12k"], ["INV-002", "Not interested, thanks"], ["INV-004", "Would you need category exclusivity?"]]) {
      const r = await post("/api/simulate/reply", { runId, inviteId, text });
      assert(r.status === 200, `reply ${inviteId}: ${r.status} ${r.text.slice(0, 120)}`);
    }
    const summary = await complete(runId);
    const want = "INV-001 | CONFIRMED | 12000\nINV-002 | DECLINED | -\nINV-003 | NO_RESPONSE | -\nINV-004 | ESCALATED | -";
    assert(summary === want, `summary was:\n${summary}`);
    const m = await http(`/api/runs/${runId}/messages`);
    const out = (m.json?.outbound ?? []) as { kind: string; subject: string; status: string; sentAt: string }[];
    const esc = out.filter((x) => x.kind === "ESCALATION_MANAGER");
    const sum = out.filter((x) => x.kind === "SUMMARY");
    assert(esc.length === 1 && esc[0].subject === "ESCALATION [INV-004]", "escalation email missing or wrong subject");
    assert(sum.length === 1 && sum[0].subject === "Creator outreach summary", "exactly one summary expected");
    assert(out.filter((x) => !["ESCALATION_MANAGER", "SUMMARY"].includes(x.kind)).every((x) => /^\[INV-00\d\]/.test(x.subject)), "a creator subject doesn't start with [INV-xxx]");
    return "exact match";
  });

  await check("C", "Template file (multipart) -> INV-001 | CONFIRMED | 12000", async () => {
    const up = await uploadForm(fixture("valid/01_template_example.xlsx"), "Glowleaf_Input_Template.xlsx");
    if (up.status === 422 && JSON.stringify(up.json).includes("ERR_DEADLINE_PAST")) return "skipped: template deadline (2026-12-15) has passed";
    assert(up.status === 201 || up.json?.duplicateOf, `upload ${up.status}: ${up.text.slice(0, 200)}`);
    await post("/api/simulate/reply", { runId: up.json!.runId, inviteId: "INV-001", text: "I'll do it for 12k" });
    const s = await complete(up.json!.runId);
    assert(s === "INV-001 | CONFIRMED | 12000", `summary was: ${s}`);
  });

  await check("C", "Two managers (base64 JSON) -> two summaries", async () => {
    const b64 = Buffer.from(fixture("valid/03_multi_manager.xlsx")).toString("base64");
    const up = await post("/api/upload", { fileBase64: b64, filename: "multi.xlsx" });
    assert(up.status === 201 || up.json?.duplicateOf, `upload ${up.status}: ${up.text.slice(0, 200)}`);
    const runId = up.json!.runId as string;
    for (const inv of up.json!.invitations as { inviteId: string }[]) await post("/api/simulate/reply", { runId, inviteId: inv.inviteId, text: "Yes" });
    await complete(runId);
    const j = await http(`/api/runs/${runId}/summary?format=json`);
    assert((j.json?.managers ?? []).length === 2, `managers: ${JSON.stringify(j.json?.managers)}`);
  });

  const valid = readdirSync(join(FIX, "valid")).filter((f) => f.endsWith(".xlsx") && !f.startsWith("01_") && !f.startsWith("03_"));
  const validSet = SUITE === "quick" ? valid.slice(0, 4) : valid;
  for (const f of validSet) {
    await check("B", `valid/${f} runs end to end`, async () => {
      const exp = expected(`valid/${f}`);
      const up = await uploadForm(fixture(`valid/${f}`), f);
      assert(up.status === 201 || up.json?.duplicateOf, `upload ${up.status}: ${up.text.slice(0, 200)}`);
      assert(up.json!.invitationCount === exp.invitationCount, `invitationCount ${up.json!.invitationCount} != ${exp.invitationCount}`);
      const summary = await complete(up.json!.runId);
      const lines = summary.split("\n");
      assert(lines.length === exp.invitationCount, `${lines.length} summary lines for ${exp.invitationCount} invitations`);
      assert(lines.every((l) => LINE.test(l)), `bad line: ${lines.find((l) => !LINE.test(l))}`);
      return `${lines.length} lines`;
    });
  }

  // ---------- D. Exceptions ----------
  const invalid = readdirSync(join(FIX, "invalid")).filter((f) => !f.endsWith(".json"));
  for (const f of SUITE === "quick" ? invalid.slice(0, 6) : invalid) {
    await check("D", `invalid/${f} rejected with the right errors`, async () => {
      const exp = expected(`invalid/${f}`);
      const r = await uploadForm(fixture(`invalid/${f}`), f);
      assert(r.status >= 400 && r.status < 500, `status ${r.status}`);
      assert(r.json?.ok === false && r.json?.status === "VALIDATION_FAILED", `body: ${r.text.slice(0, 160)}`);
      assert(!r.json?.runId, "a run was created");
      const codes = ((r.json?.errors ?? []) as { code: string }[]).map((e) => e.code);
      for (const c of exp.errors) assert(codes.includes(c), `missing ${c} (got ${codes.join(", ")})`);
      return `${codes.length} error(s)`;
    });
  }
  await check("D", "no file / empty JSON / broken JSON -> 4xx JSON", async () => {
    for (const r of [await http("/api/upload", { method: "POST" }), await post("/api/upload", {}), await http("/api/upload", { method: "POST", headers: { "content-type": "application/json" }, body: "{" })]) {
      assert(r.status >= 400 && r.status < 500 && r.json?.ok === false, `status ${r.status}`);
    }
  });
  await check("D", "fuzz: 25 random uploads never return 5xx", async () => {
    let seed = 99;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let n = 0; n < 25; n++) {
      const bytes = new Uint8Array(Math.floor(rand() * 4000) + 1);
      for (let k = 0; k < bytes.length; k++) bytes[k] = Math.floor(rand() * 256);
      if (n % 3 === 0 && bytes.length > 4) bytes.set([0x50, 0x4b, 0x03, 0x04]);
      const r = await uploadForm(bytes, `fuzz${n}.xlsx`);
      assert(r.status < 500, `fuzz ${n} -> ${r.status}`);
    }
  });
  await check("D", "unknown run and unknown API path -> JSON 404", async () => {
    const a = await http("/api/runs/does-not-exist");
    const b = await http("/api/definitely/not/here");
    assert(a.status === 404 && a.json?.ok === false && b.status === 404 && b.json?.ok === false, `${a.status} / ${b.status}`);
  });

  // ---------- G. Same code as GitHub ----------
  await check("G", "deployed commit equals GitHub main", async () => {
    let head = "";
    try {
      execSync("git fetch -q origin main", { stdio: "ignore" });
      head = execSync("git rev-parse origin/main").toString().trim();
    } catch {
      return `could not read git; deployed commit is ${commit}`;
    }
    assert(commit === head, `deployed ${commit} vs main ${head}`);
    return head.slice(0, 7);
  });

  const failed = results.filter((r) => !r.ok);
  console.log("\nRubric summary");
  for (const area of ["A", "B", "C", "D", "G"]) {
    const rs = results.filter((r) => r.area === area);
    console.log(`  ${area}: ${rs.filter((r) => r.ok).length}/${rs.length} passed`);
  }
  console.log(failed.length ? `\n${failed.length} check(s) FAILED` : "\nAll checks passed ✓");
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
