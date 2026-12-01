import { timingSafeEqual } from "node:crypto";
import { connectWithCode } from "@/server/email/gmail";
import { safe } from "@/server/http";
import { log } from "@/server/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const back = (origin: string, params: Record<string, string>) =>
  new Response(null, { status: 303, headers: { Location: `${origin}/settings?${new URLSearchParams(params)}`, "Set-Cookie": "g_oauth_state=; Path=/api/auth/google; Max-Age=0", "Cache-Control": "no-store" } });

/** Google sends the user back here with a one-time code; we swap it for tokens and store the connection. */
export const GET = safe(async (req: Request) => {
  const url = new URL(req.url);
  const origin = url.origin;
  if (url.searchParams.get("error")) return back(origin, { gmail: "error", message: "You cancelled the Google sign-in." });
  const state = url.searchParams.get("state") ?? "";
  const cookie = (req.headers.get("cookie") ?? "").match(/(?:^|;\s*)g_oauth_state=([^;]+)/)?.[1] ?? "";
  const valid = state.length > 10 && state.length === cookie.length && timingSafeEqual(Buffer.from(state), Buffer.from(cookie));
  if (!valid) return back(origin, { gmail: "error", message: "The sign-in link expired. Click Connect Gmail again." });
  const code = url.searchParams.get("code");
  if (!code) return back(origin, { gmail: "error", message: "Google didn't send a sign-in code. Try again." });
  try {
    const r = await connectWithCode(code, origin);
    return r.ok ? back(origin, { gmail: "connected" }) : back(origin, { gmail: "error", message: r.message });
  } catch (err) {
    log.error("gmail connect failed", { err: String(err).slice(0, 300) });
    return back(origin, { gmail: "error", message: "Connecting Gmail failed. Try again in a minute." });
  }
});
