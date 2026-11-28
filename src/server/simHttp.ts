import { z } from "zod";
import { env } from "./env";
import { jsonError } from "./http";
import { findRun } from "./runs/status";

// Shared bits for /api/simulate/* (SPEC §15.3). Disabled with SIMULATION_ENABLED=false.

export const simDisabled = () => (env.SIMULATION_ENABLED ? null : jsonError(404, "SIMULATION_DISABLED", "The simulator is turned off on this deployment."));

export const runRef = z.string().trim().min(1).max(64);

export async function resolveRunId(ref: string | undefined | null) {
  if (!ref) return null;
  const run = await findRun(ref);
  return run?.id ?? undefined;
}

export const notFoundInvite = (inviteId: string) => jsonError(404, "INVITATION_NOT_FOUND", `No invitation ${inviteId} found.`);
