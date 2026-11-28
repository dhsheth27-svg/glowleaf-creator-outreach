import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/health/route";

describe("GET /api/health", () => {
  it("returns JSON with booleans only, never secret values", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ emailTransport: "console", commit: null });
    for (const v of Object.values(body.checks)) expect(typeof v).toBe("boolean");
  });
});
