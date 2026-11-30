import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// The Gemini reader against a fake Google endpoint: happy path, schema fallback, retries, junk.

const ctx = { campaign: "Glow Serum Launch", product: null, deliverables: "1 Reel and 2 Stories", postDeadline: "2026-12-15", offerOnTable: 10000, lastAsk: "we made our initial offer" };
const good = {
  is_auto_reply: false, opt_out: false, alternate_channel_only: false, decline: false, accept: true,
  fee: { amount: 12000, firm: true, range_min: null, range_max: null, basis: "total", currency: "INR", plus_gst: false, raw_text: "12k" },
  out_of_scope: [], questions: [], language: "en", injection_attempt: false, confidence: 0.95, summary: "Agrees at 12k.",
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const candidate = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });

let geminiRead: typeof import("@/server/llm/gemini").geminiRead;
let retryDelayMs: typeof import("@/server/llm/gemini").retryDelayMs;
let resetCooldown: () => void;
beforeAll(async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  ({ geminiRead, retryDelayMs, resetGeminiCooldownForTests: resetCooldown } = await import("@/server/llm/gemini"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetCooldown();
});

describe("gemini reader", () => {
  it("returns a validated reading and never sends the maximum fee", async () => {
    const fetchMock = vi.fn(async () => reply(200, candidate(JSON.stringify(good))));
    vi.stubGlobal("fetch", fetchMock);
    const r = await geminiRead("I'll do it for 12k", ctx);
    expect(r).toMatchObject({ accept: true, fee: { amount: 12000, firm: true }, confidence: 0.95 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/models\/[^/]+:generateContent$/);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(String(init.body));
    expect(body.generationConfig).toMatchObject({ responseMimeType: "application/json", temperature: 0 });
    expect(body.generationConfig.responseJsonSchema).toBeTruthy();
    expect(body.contents[0].parts[0].text).toContain("<creator_message>");
    expect(JSON.stringify(body)).not.toMatch(/14000|14,000|max_fee/);
  });

  it("falls back to plain JSON mode when the schema is rejected", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply(400, { error: { message: "Unknown name responseJsonSchema" } }))
      .mockResolvedValueOnce(reply(200, candidate("```json\n" + JSON.stringify(good) + "\n```")));
    vi.stubGlobal("fetch", fetchMock);
    expect((await geminiRead("12k", ctx))?.fee?.amount).toBe(12000);
    expect(JSON.parse(String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body)).generationConfig.responseJsonSchema).toBeUndefined();
  });

  it("waits as told on 429, then succeeds", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(reply(429, { error: { message: "quota", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "0.01s" }] } }))
      .mockResolvedValueOnce(reply(200, candidate(JSON.stringify(good))));
    vi.stubGlobal("fetch", fetchMock);
    expect((await geminiRead("12k", ctx))?.fee?.amount).toBe(12000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("never waits past its 25 s budget: after one long wait, rules decide alone", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    try {
      const fetchMock = vi.fn(async () => reply(429, { error: { message: "quota", details: [{ retryDelay: "18s" }] } }));
      vi.stubGlobal("fetch", fetchMock);
      const p = geminiRead("12k", ctx);
      await vi.advanceTimersByTimeAsync(20_000); // one 18 s wait, then it stops
      expect(await p).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
      // While Google's wait runs, the next reply skips Gemini at once.
      expect(await geminiRead("12k", ctx)).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads Google's retry waits in every format, capped at an hour", () => {
    const d = (retryDelay: string) => retryDelayMs({ error: { details: [{ retryDelay }] } }, 0);
    expect(d("12s")).toBe(12_250);
    expect(d("0.5s")).toBe(750);
    expect(d("1m30s")).toBe(90_250);
    expect(d("15027.8s")).toBe(3_600_000);
    expect(d("4h10m27.84s")).toBe(3_600_000);
    expect(d("junk")).toBe(800);
  });

  it("a daily-quota 429 (wait of hours) skips Gemini at once, with no wait, and stays skipped", async () => {
    const fetchMock = vi.fn(async () => reply(429, { error: { message: "quota", details: [{ retryDelay: "15027s" }] } }));
    vi.stubGlobal("fetch", fetchMock);
    const t0 = Date.now();
    expect(await geminiRead("12k", ctx)).toBeNull();
    expect(await geminiRead("12k", ctx)).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives up quietly after repeated 429s", async () => {
    const fetchMock = vi.fn(async () => reply(429, { error: { message: "quota", details: [{ retryDelay: "0.01s" }] } }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await geminiRead("12k", ctx)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("returns null for junk or invalid output", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(200, candidate("not json"))));
    expect(await geminiRead("12k", ctx)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => reply(200, candidate(JSON.stringify({ ...good, confidence: 7 })))));
    expect(await geminiRead("12k", ctx)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => reply(200, { candidates: [] })));
    expect(await geminiRead("12k", ctx)).toBeNull();
    const badKey = vi.fn(async () => reply(400, { error: { message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } }));
    vi.stubGlobal("fetch", badKey);
    expect(await geminiRead("12k", ctx)).toBeNull();
    expect(badKey).toHaveBeenCalledTimes(1); // a bad key is not mistaken for a schema problem
  });
});
