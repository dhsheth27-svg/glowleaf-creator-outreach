import { randomBytes } from "node:crypto";
import { consentUrl, gmailConfigured } from "@/server/email/gmail";
import { env } from "@/server/env";
import { safe } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Connect Gmail": off to Google's consent screen, with a one-time state value to stop forged callbacks. */
export const GET = safe(async (req: Request) => {
  const origin = new URL(req.url).origin;
  if (!gmailConfigured()) return Response.redirect(`${origin}/settings?gmail=not_configured`, 303);
  if (!env.GOOGLE_ALLOWED_EMAIL) return Response.redirect(`${origin}/settings?gmail=no_allowed_email`, 303);
  const state = randomBytes(24).toString("base64url");
  return new Response(null, {
    status: 303,
    headers: {
      Location: consentUrl(origin, state),
      "Set-Cookie": `g_oauth_state=${state}; Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
      "Cache-Control": "no-store",
    },
  });
});
