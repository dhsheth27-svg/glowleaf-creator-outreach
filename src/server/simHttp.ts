import { z } from "zod";
import { env } from "./env";
import { jsonError } from "./http";
import { findRun } from "./runs/status";
import { rateLimit } from "./rateLimit";

// Shared bits for /api/simulate/* (SPEC §15.3). Disabled with SIMULATION_ENABLED=false.

/** Disabled -> 404; too many calls -> 429; otherwise null (carry on). */
export async function simGate(req: Request): Promise<Response | null> {
  if (!env.SIMULATION_ENABLED) return jsonError(404, "SIMULATION_DISABLED", "The simulator is turned off on this deployment.");
  return rateLimit(req, "simulate", env.RATE_LIMIT_SIMULATE_PER_MINUTE);
}

export const runRef = z.string().trim().min(1).max(64);

export async function resolveRunId(ref: string | undefined | null) {
  if (!ref) return null;
  const run = await findRun(ref);
  return run?.id ?? undefined;
}

export const notFoundInvite = (inviteId: string) => jsonError(404, "INVITATION_NOT_FOUND", `No invitation ${inviteId} found.`);
