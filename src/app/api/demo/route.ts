import { z } from "zod";
import { api, readJson } from "@/server/http";
import { dispatchOutbox } from "@/server/email/outbox";
import { createRun } from "@/server/runs/createRun";
import { simulateReply } from "@/server/runs/simulate";
import { BRIEF_SCRIPT, CAMPAIGN_SCRIPT, sampleWorkbook } from "@/server/samples";
import { tickRun } from "@/server/scheduler/tick";
import { simGate } from "@/server/simHttp";

export const runtime = "nodejs";
export const maxDuration = 60;

const Body = z.object({ scenario: z.enum(["brief", "campaign", "broken"]).default("brief"), manager: z.string().email().optional(), play: z.boolean().default(true) });

/** One-click demo: upload a sample roster through the real pipeline and (optionally) play scripted replies. */
export const POST = api(async (req: Request) => {
  const off = await simGate(req);
  if (off) return off;
  const b = await readJson(req, Body);
  const { bytes, filename } = sampleWorkbook(b.scenario, b.manager);
  const out = await createRun(bytes, filename);
  if (out.kind === "invalid") return Response.json(out.body, { status: out.httpStatus });
  if (out.kind === "valid") return Response.json(out.body);
  await dispatchOutbox({ runId: out.runId, limit: 500 });
  await tickRun(out.runId);
  const played: { inviteId: string; newState: string }[] = [];
  if (b.play && out.kind === "created") {
    for (const s of b.scenario === "brief" ? BRIEF_SCRIPT : CAMPAIGN_SCRIPT) {
      const r = await simulateReply({ runId: out.runId, inviteId: s.inviteId, text: s.text });
      if (r && !r.duplicate && r.routed) played.push({ inviteId: s.inviteId, newState: r.newState });
    }
  }
  return Response.json({ ok: true, runId: out.runId, duplicateOf: out.kind === "duplicate" ? out.runId : undefined, played, links: out.body.links }, { status: 201 });
});
