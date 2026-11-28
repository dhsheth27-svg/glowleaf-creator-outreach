import { api } from "@/server/http";
import { listRuns } from "@/server/runs/status";
import { handleUpload } from "@/server/uploadHandler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Recent runs. */
export const GET = api(async (req: Request) => {
  const limit = Math.min(100, Math.max(1, Number(new URL(req.url).searchParams.get("limit") ?? 20) || 20));
  return Response.json({ ok: true, runs: await listRuns(limit) });
});

/** Alias of POST /api/upload. */
export const POST = handleUpload;
