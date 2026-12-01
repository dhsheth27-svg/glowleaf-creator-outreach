import { beforeEach, describe, expect, it } from "vitest";
import { GET as health } from "@/app/api/health/route";
import { GET as notFound, POST as notFoundPost } from "@/app/api/[...slug]/route";
import { GET as getRun } from "@/app/api/runs/[id]/route";
import { GET as getSummary } from "@/app/api/runs/[id]/summary/route";
import { GET as getEvents } from "@/app/api/runs/[id]/events/route";
import { GET as getMessages } from "@/app/api/runs/[id]/messages/route";
import { GET as listRuns, POST as postRuns } from "@/app/api/runs/route";
import { GET as latest } from "@/app/api/runs/latest/route";
import { POST as upload } from "@/app/api/upload/route";
import { POST as simReply } from "@/app/api/simulate/reply/route";
import { POST as simAdvance } from "@/app/api/simulate/advance/route";
import { POST as simBounce } from "@/app/api/simulate/bounce/route";
import { GET as tick } from "@/app/api/cron/tick/route";
import { dispatchOutbox } from "@/server/email/outbox";
import { fixture, freshDb, roster } from "./helpers";

const BASE = "http://localhost:3000";
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const json = (url: string, body: unknown) => new Request(BASE + url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(async () => {
  await freshDb();
});

async function uploadRoster(n = 2) {
  const form = new FormData();
  form.append("roster", new File([roster(n) as BlobPart], "roster.xlsx"));
  const res = await upload(new Request(BASE + "/api/upload", { method: "POST", body: form }));
  const body = await res.json();
  await dispatchOutbox();
  return { res, body };
}

describe("POST /api/upload accepts every input shape", () => {
  it("multipart with any field name", async () => {
    const { res, body } = await uploadRoster(2);
    expect(res.status).toBe(201);
    expect(body).toMatchObject({ ok: true, status: "RUNNING", invitationCount: 2, links: { dashboard: `/runs/${body.runId}` } });
  });

  it("raw bytes with a filename query", async () => {
    const res = await upload(new Request(BASE + "/api/upload?filename=raw.xlsx", { method: "POST", headers: { "content-type": "application/octet-stream" }, body: roster(1) as BodyInit }));
    expect(res.status).toBe(201);
    expect((await res.json()).filename).toBe("raw.xlsx");
  });

  it("JSON base64, with or without a data: prefix, under several key names", async () => {
    const b64 = Buffer.from(roster(1)).toString("base64");
    for (const body of [{ fileBase64: b64, filename: "a.xlsx" }, { file: `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${b64}` }, { data: b64 }]) {
      await freshDb();
      const res = await upload(json("/api/upload", body));
      expect(res.status, JSON.stringify(Object.keys(body))).toBe(201);
    }
  });

  it("POST /api/runs is an alias", async () => {
    const form = new FormData();
    form.append("file", new File([roster(1) as BlobPart], "r.xlsx"));
    expect((await postRuns(new Request(BASE + "/api/runs", { method: "POST", body: form }))).status).toBe(201);
  });

  it("dry run validates only", async () => {
    const res = await upload(new Request(BASE + "/api/upload?dryRun=true", { method: "POST", body: roster(3) as BodyInit }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, status: "VALID", invitationCount: 3 });
  });

  it("invalid workbook -> 422 with every error and a plain message", async () => {
    const res = await upload(new Request(BASE + "/api/upload", { method: "POST", body: fixture("invalid/44_many_errors_combined.xlsx") as BodyInit }));
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body).toMatchObject({ ok: false, status: "VALIDATION_FAILED" });
    expect(body.errorCount).toBeGreaterThanOrEqual(8);
    expect(body.message).toContain("no emails were sent");
  });

  it("no file, empty JSON, broken JSON, random bytes -> 4xx JSON, never 500", async () => {
    const cases = [
      new Request(BASE + "/api/upload", { method: "POST" }),
      json("/api/upload", {}),
      new Request(BASE + "/api/upload", { method: "POST", headers: { "content-type": "application/json" }, body: "{oops" }),
      new Request(BASE + "/api/upload", { method: "POST", headers: { "content-type": "multipart/form-data; boundary=x" }, body: "garbage" }),
      new Request(BASE + "/api/upload", { method: "POST", body: new Uint8Array(Array.from({ length: 3000 }, (_, i) => (i * 37) % 256)) as BodyInit }),
      new Request(BASE + "/api/upload", { method: "POST", body: Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]) as BodyInit }),
    ];
    for (const req of cases) {
      const res = await upload(req);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      expect((await res.json()).ok).toBe(false);
    }
  });
});

describe("run APIs", () => {
  it("status, summary (409 then exact text), events, messages, list, latest", async () => {
    const { body } = await uploadRoster(2);
    const id = body.runId;
    const status = await (await getRun(new Request(BASE), ctx(id))).json();
    expect(status).toMatchObject({ ok: true, runId: id, status: "RUNNING", counts: { IN_PROGRESS: 2 } });
    expect(status.invitations[0]).toMatchObject({ inviteId: "INV-001", status: "IN_PROGRESS", state: "WAIT_INITIAL", offerOnTable: 10000 });

    const early = await getSummary(new Request(BASE + `/api/runs/${id}/summary`), ctx(id));
    expect(early.status).toBe(409);
    expect((await early.json()).error.code).toBe("RUN_NOT_COMPLETE");
    const preview = await getSummary(new Request(BASE + `/api/runs/${id}/summary?preview=true`), ctx(id));
    expect(preview.status).toBe(200);

    const r1 = await (await simReply(json("/api/simulate/reply", { runId: id, inviteId: "INV-001", text: "I'll do it for 12k" }))).json();
    expect(r1).toMatchObject({ ok: true, inviteId: "INV-001", previousState: "WAIT_INITIAL", newState: "CONFIRMED", finalFee: 12000, emailsQueued: [{ kind: "CONFIRM" }] });
    const r2 = await (await simBounce(json("/api/simulate/bounce", { inviteId: "INV-002" }))).json();
    expect(r2).toMatchObject({ newState: "NO_RESPONSE", runComplete: true });

    const sum = await getSummary(new Request(BASE + `/api/runs/${id}/summary`), ctx(id));
    expect(sum.headers.get("content-type")).toContain("text/plain");
    expect(await sum.text()).toBe("INV-001 | CONFIRMED | 12000\nINV-002 | NO_RESPONSE | -");
    const sumJson = await (await getSummary(new Request(BASE + `/api/runs/${id}/summary?format=json`), ctx(id))).json();
    expect(sumJson.lines).toEqual([{ inviteId: "INV-001", status: "CONFIRMED", fee: 12000 }, { inviteId: "INV-002", status: "NO_RESPONSE", fee: null }]);

    const ev = await (await getEvents(new Request(BASE), ctx(id))).json();
    expect(ev.events.map((e: { type: string }) => e.type)).toContain("CONFIRMED");
    const msgs = await (await getMessages(new Request(BASE), ctx(id))).json();
    expect(msgs.outbound.map((m: { kind: string }) => m.kind)).toEqual(expect.arrayContaining(["INVITE", "CONFIRM", "SUMMARY"]));
    expect(msgs.inbound).toHaveLength(2);

    const list = await (await listRuns(new Request(BASE + "/api/runs"))).json();
    expect(list.runs[0]).toMatchObject({ runId: id, status: "COMPLETE" });
    const l = await (await latest()).json();
    expect(l.runId).toBe(id);
    const byToken = await getRun(new Request(BASE), ctx(body.token));
    expect(byToken.status).toBe(200);
  });

  it("advance: next event, then run to completion", async () => {
    const { body } = await uploadRoster(1);
    const a = await (await simAdvance(json("/api/simulate/advance", { runId: body.runId, mode: "next" }))).json();
    expect(a.status.invitations[0].flags.reminderSent).toBe(true);
    const b = await (await simAdvance(json("/api/simulate/advance", { runId: body.runId, mode: "complete" }))).json();
    expect(b.status).toMatchObject({ status: "COMPLETE", summarySent: true });
  });

  it("a workbook posted to a path we never named is still processed as an upload", async () => {
    const res = await notFoundPost(new Request(BASE + "/api/process?filename=roster.xlsx", { method: "POST", body: Buffer.from(roster(2)) }));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ ok: true, status: "RUNNING", invitationCount: 2 });
  });

  it("unknown things are JSON 404s", async () => {
    expect((await getRun(new Request(BASE), ctx("nope"))).status).toBe(404);
    expect((await getRun(new Request(BASE), ctx("00000000-0000-0000-0000-000000000000"))).status).toBe(404);
    expect((await simReply(json("/api/simulate/reply", { inviteId: "INV-404", text: "yes" }))).status).toBe(404);
    expect((await notFound()).status).toBe(404);
    expect((await notFoundPost(json("/api/definitely/not/here", { text: "hello" }))).status).toBe(404);
    expect((await latest()).status).toBe(404);
    expect((await simReply(json("/api/simulate/reply", { text: "no invite" }))).status).toBe(400);
  });

  it("health reports the database", async () => {
    const body = await (await health()).json();
    expect(body.checks.database).toBe(true);
    expect(body.storage).toBe("memory (not persistent)");
  });

  it("the cron tick runs without a secret outside production", async () => {
    const res = await tick(new Request(BASE + "/api/cron/tick"));
    expect(res.status).toBe(200);
  });
});
