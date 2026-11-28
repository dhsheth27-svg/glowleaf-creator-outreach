import { after } from "next/server";
import { log } from "./log";
import { rateLimit } from "./rateLimit";
import { issue } from "@/core/workbook/errors";
import { env } from "./env";
import { dispatchOutbox } from "./email/outbox";
import { BadRequest, readUpload, safe } from "./http";
import { createRun, noFileFailure, validationFailure } from "./runs/createRun";
import { tickRun } from "./scheduler/tick";

// POST /api/upload and POST /api/runs (SPEC §15.1).

// shortcut: per-instance memory for Idempotency-Key replays; a cross-instance replay just re-runs the
// upload, and the double-submit guard (same bytes within 10 s) still returns the first run.
const replays = new Map<string, { at: number; status: number; body: unknown }>();

/** Run work after the response; outside a request (tests, scripts) just run it now. */
export function later(fn: () => Promise<unknown>) {
  const run = () => fn().catch((err) => log.error("background work failed", { err: String(err).slice(0, 300) }));
  try {
    after(run);
  } catch {
    void run();
  }
}

export const handleUpload = safe(async (req: Request) => {
  const limited = await rateLimit(req, "upload", env.RATE_LIMIT_UPLOADS_PER_MINUTE);
  if (limited) return limited;
  const url = new URL(req.url);
  const flag = (url.searchParams.get("dryRun") ?? url.searchParams.get("dry_run") ?? url.searchParams.get("validateOnly") ?? "").toLowerCase();
  const dryRun = ["1", "true", "yes", "on"].includes(flag);
  const key = req.headers.get("idempotency-key");
  if (key) {
    const hit = replays.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return Response.json(hit.body, { status: hit.status });
  }

  let upload;
  try {
    upload = await readUpload(req, env.MAX_UPLOAD_BYTES);
  } catch (err) {
    if (!(err instanceof BadRequest)) throw err;
    const code = err.code === "ERR_FILE_TOO_LARGE" ? "ERR_FILE_TOO_LARGE" : "ERR_NO_FILE";
    const fix = code === "ERR_FILE_TOO_LARGE" ? "Remove unused sheets or images and upload again." : "Attach the roster workbook (.xlsx) as a file.";
    return Response.json(validationFailure([issue(code, {}, err.message, fix)], []), { status: err.status === 413 ? 413 : env.VALIDATION_ERROR_HTTP_STATUS });
  }
  if (!upload.bytes) return Response.json(noFileFailure(), { status: env.VALIDATION_ERROR_HTTP_STATUS });

  const out = await createRun(upload.bytes, upload.filename, { dryRun });
  if (out.kind === "created") {
    const runId = out.runId;
    // Send invites after responding, so the upload returns in seconds even for 200 creators.
    later(async () => {
      await dispatchOutbox({ runId, limit: 500 });
      await tickRun(runId);
    });
  } else if (out.kind === "invalid") {
    later(() => dispatchOutbox());
  }
  if (key) replays.set(key, { at: Date.now(), status: out.httpStatus, body: out.body });
  return Response.json(out.body, { status: out.httpStatus });
});
