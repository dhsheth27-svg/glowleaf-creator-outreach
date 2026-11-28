import { beforeEach, describe, expect, it } from "vitest";
import { setNowForTests } from "@/server/clock";
import { rateLimit } from "@/server/rateLimit";
import { freshDb, FIXED_NOW } from "./helpers";

beforeEach(async () => {
  await freshDb();
});

const req = (ip: string) => new Request("http://x/api/upload", { headers: { "x-forwarded-for": `${ip}, 10.0.0.1` } });

describe("rate limit", () => {
  it("allows N per minute per IP, then 429 with Retry-After, then resets", async () => {
    let t = FIXED_NOW;
    setNowForTests(() => t);
    expect(await rateLimit(req("1.1.1.1"), "upload", 2)).toBeNull();
    expect(await rateLimit(req("1.1.1.1"), "upload", 2)).toBeNull();
    const blocked = await rateLimit(req("1.1.1.1"), "upload", 2);
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get("Retry-After")).toBeTruthy();
    expect((await blocked!.json()).error.code).toBe("RATE_LIMITED");
    expect(await rateLimit(req("2.2.2.2"), "upload", 2)).toBeNull(); // other IPs unaffected
    t += 61_000;
    expect(await rateLimit(req("1.1.1.1"), "upload", 2)).toBeNull();
  });

  it("0 turns it off", async () => {
    for (let i = 0; i < 5; i++) expect(await rateLimit(req("3.3.3.3"), "upload", 0)).toBeNull();
  });
});
