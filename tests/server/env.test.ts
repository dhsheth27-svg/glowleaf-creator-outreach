import { describe, expect, it } from "vitest";
import { isTestAddress } from "@/server/email/transport";
import { parseEnv } from "@/server/env";

describe("parseEnv", () => {
  it("applies SPEC §5 defaults when nothing is set", () => {
    const { env, missing } = parseEnv({});
    expect(env.REMINDER_AFTER_SECONDS).toBe(1200);
    expect(env.HARD_FINALIZE_SECONDS).toBe(6000);
    expect(env.ENGAGED_SILENCE_STATUS).toBe("DECLINED");
    expect(env.VALIDATION_ERROR_HTTP_STATUS).toBe(422);
    expect(env.SIMULATION_ENABLED).toBe(true);
    expect(env.EMAIL_TRANSPORT).toBe("console");
    expect(missing).toEqual(["DATABASE_URL"]);
  });

  it("falls back to defaults on malformed values instead of throwing", () => {
    const { env } = parseEnv({
      REMINDER_AFTER_SECONDS: "soon",
      GST_POLICY: "whatever",
      SIMULATION_ENABLED: "yes",
      VALIDATION_ERROR_HTTP_STATUS: "500",
      CLASSIFIER_CONFIDENCE_THRESHOLD: "7",
    });
    expect(env.REMINDER_AFTER_SECONDS).toBe(1200);
    expect(env.GST_POLICY).toBe("clarify");
    expect(env.SIMULATION_ENABLED).toBe(true);
    expect(env.VALIDATION_ERROR_HTTP_STATUS).toBe(422);
    expect(env.CLASSIFIER_CONFIDENCE_THRESHOLD).toBe(0.7);
  });

  it("reads valid overrides", () => {
    const { env } = parseEnv({ REMINDER_AFTER_SECONDS: "60", VALIDATION_ERROR_HTTP_STATUS: "200", SIMULATION_ENABLED: "false" });
    expect(env.REMINDER_AFTER_SECONDS).toBe(60);
    expect(env.VALIDATION_ERROR_HTTP_STATUS).toBe(200);
    expect(env.SIMULATION_ENABLED).toBe(false);
  });

  it("keeps email simulated until it is switched on explicitly, and flags prod-required values", () => {
    const { env, missing } = parseEnv({ RESEND_API_KEY: "re_x", VERCEL_ENV: "production", DATABASE_URL: "postgres://x" });
    expect(env.EMAIL_TRANSPORT).toBe("console");
    expect(missing).toEqual(["APP_BASE_URL", "CRON_SECRET"]);
    expect(parseEnv({ EMAIL_TRANSPORT: "resend" }).missing).toContain("RESEND_API_KEY");
  });
});

describe("test addresses are always simulated", () => {
  it("knows reserved domains", () => {
    for (const a of ["riya.kapoor@example.com", "m@EXAMPLE.org", "x@sub.example.net", "a@foo.test", "Name <a@b.invalid>", "a@localhost"]) expect(isTestAddress(a), a).toBe(true);
    for (const a of ["riya@gmail.com", "a@examples.com", "a@myexample.com", "a@outlook.in"]) expect(isTestAddress(a), a).toBe(false);
  });
});
