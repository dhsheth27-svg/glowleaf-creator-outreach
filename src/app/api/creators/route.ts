import { api } from "@/server/http";
import { creatorsDirectory } from "@/server/runs/status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every creator across every run, with their history. */
export const GET = api(async () => Response.json({ ok: true, creators: await creatorsDirectory() }));
