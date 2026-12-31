import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { hasSupabaseAdminKey, validateProductionEnvironment } from "./production-env-contract.mjs";

const validProductionEnv = () => ({
  VERCEL_ENV: "production",
  NEXT_PUBLIC_APP_URL: "https://app.example.com",
  NEXT_PUBLIC_SUPABASE_URL: "https://production-ref.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "server-only-service-key",
  CRON_SECRET: "c".repeat(48),
  WEBHOOK_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
});

describe("production deployment environment gate", () => {
  it("accepts a separately provisioned Supabase project and a verified HTTPS domain", () => {
    expect(validateProductionEnvironment(validProductionEnv())).toEqual([]);
  });

  it("does not block local development or preview builds", () => {
    expect(validateProductionEnvironment({ VERCEL_ENV: "preview" })).toEqual([]);
    expect(validateProductionEnvironment({})).toEqual([]);
  });

  it("blocks production builds that still point at the shared development Supabase project", () => {
    const env: Record<string, string> = validProductionEnv();
    env.NEXT_PUBLIC_SUPABASE_URL = "https://iuwnpzmosyoeixdtlbae.supabase.co";
    expect(validateProductionEnvironment(env).join("\n")).toContain("cannot use the pactora-dev Supabase project");
  });

  it("requires the custom HTTPS production origin instead of a Vercel fallback", () => {
    const env: Record<string, string> = validProductionEnv();
    env.NEXT_PUBLIC_APP_URL = "https://pactora-nine.vercel.app";
    expect(validateProductionEnvironment(env).join("\n")).toContain("verified custom production domain");
  });

  it("rejects missing operational secrets and malformed encryption keys", () => {
    const env: Record<string, string> = validProductionEnv();
    delete env.SUPABASE_SERVICE_ROLE_KEY;
    env.CRON_SECRET = "short";
    env.WEBHOOK_ENCRYPTION_KEY = "not-a-valid-key";
    const errors = validateProductionEnvironment(env).join("\n");
    expect(errors).toContain("SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY is required");
    expect(errors).toContain("CRON_SECRET must contain at least 32 characters");
    expect(errors).toContain("WEBHOOK_ENCRYPTION_KEY must be a canonical base64-encoded 32-byte key");
  });

  it("accepts the newer Supabase secret key in place of the legacy service-role key", () => {
    const env: Record<string, string> = validProductionEnv();
    delete env.SUPABASE_SERVICE_ROLE_KEY;
    env.SUPABASE_SECRET_KEY = "server-only-secret-key";
    expect(validateProductionEnvironment(env)).toEqual([]);
  });

  it("requires PACTOR-AI server variables as a complete HTTPS-only group", () => {
    const env: Record<string, string> = validProductionEnv();
    env.PACTOR_AI_API_BASE_URL = "https://inference.example.com/v1";
    expect(validateProductionEnvironment(env).join("\n")).toContain("must be configured together");
    env.PACTOR_AI_API_KEY = "p".repeat(32);
    env.PACTOR_AI_MODEL = "Qwen/Qwen3.6-35B-A3B";
    expect(validateProductionEnvironment(env)).toEqual([]);
    env.PACTOR_AI_API_BASE_URL = "http://inference.example.com/v1";
    expect(validateProductionEnvironment(env).join("\\n")).toContain("must use HTTPS in production");
  });

  it("accepts the official DeepSeek root URL used by the project configuration", () => {
    const env: Record<string, string> = validProductionEnv();
    env.PACTOR_AI_API_BASE_URL = "https://api.deepseek.com";
    env.PACTOR_AI_API_KEY = "server-provider-key";
    env.PACTOR_AI_MODEL = "deepseek-flash";
    expect(validateProductionEnvironment(env)).toEqual([]);
  });

  it("accepts a provider root URL with a trailing slash", () => {
    const env: Record<string, string> = validProductionEnv();
    env.PACTOR_AI_API_BASE_URL = "https://api.deepseek.com/";
    env.PACTOR_AI_API_KEY = "server-provider-key";
    env.PACTOR_AI_MODEL = "deepseek-flash";
    expect(validateProductionEnvironment(env)).toEqual([]);
  });

  it("rejects provider URLs with credentials, query strings or fragments", () => {
    const env: Record<string, string> = validProductionEnv();
    env.PACTOR_AI_API_KEY = "server-provider-key";
    env.PACTOR_AI_MODEL = "deepseek-flash";
    for (const endpoint of [
      "https://user:password@api.deepseek.com",
      "https://api.deepseek.com?debug=true",
      "https://api.deepseek.com#fragment",
    ]) {
      env.PACTOR_AI_API_BASE_URL = endpoint;
      expect(validateProductionEnvironment(env).join("\n")).toContain("clean provider root URL");
    }
  });

  it("reports malformed provider URLs without requiring a /v1 suffix", () => {
    const env: Record<string, string> = validProductionEnv();
    env.PACTOR_AI_API_BASE_URL = "not-a-url";
    env.PACTOR_AI_API_KEY = "server-provider-key";
    env.PACTOR_AI_MODEL = "deepseek-flash";
    expect(validateProductionEnvironment(env).join("\n")).toContain("valid absolute HTTPS URL");
  });

  it("still rejects arbitrary provider paths instead of silently accepting them", () => {
    const env: Record<string, string> = validProductionEnv();
    env.PACTOR_AI_API_BASE_URL = "https://inference.example.com/api";
    env.PACTOR_AI_API_KEY = "server-provider-key";
    env.PACTOR_AI_MODEL = "deepseek-flash";
    expect(validateProductionEnvironment(env).join("\n")).toContain("provider root URL or an OpenAI-compatible /v1 endpoint");
  });

  it("rejects attempts to expose privileged Supabase credentials to the browser", () => {
    const env: Record<string, string> = validProductionEnv();
    env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY = "must-not-be-public";
    env.NEXT_PUBLIC_PACTOR_AI_API_KEY = "must-not-be-public";
    expect(validateProductionEnvironment(env).join("\n")).toContain("must never use NEXT_PUBLIC_ variables");
  });
});


describe("Supabase server-side admin credential detection", () => {
  it("recognizes the modern secret key and the legacy service-role key", () => {
    expect(hasSupabaseAdminKey({ SUPABASE_SECRET_KEY: " modern-secret " })).toBe(true);
    expect(hasSupabaseAdminKey({ SUPABASE_SERVICE_ROLE_KEY: "legacy-service-role" })).toBe(true);
  });

  it("does not treat missing or whitespace-only admin credentials as configured", () => {
    expect(hasSupabaseAdminKey({})).toBe(false);
    expect(hasSupabaseAdminKey({ SUPABASE_SECRET_KEY: "   ", SUPABASE_SERVICE_ROLE_KEY: "" })).toBe(false);
  });
});


describe("Supabase preflight integration", () => {
  const runPreflight = (extraEnv: Record<string, string | undefined>) => {
    const result = spawnSync(process.execPath, ["scripts/check-supabase-env.mjs"], {
      cwd: process.cwd(),
      encoding: "utf8",
      env: {
        ...process.env,
        NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-anon-key",
        CRON_SECRET: "c".repeat(48),
        ...extraEnv,
      },
    });
    return { status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
  };

  it("reports the modern Supabase secret as configured", () => {
    const result = runPreflight({ SUPABASE_SECRET_KEY: "modern-secret" });
    expect(result.status).toBe(0);
    expect(result.output).toContain("A server-side Supabase admin key is present");
    expect(result.output).not.toContain("SUPABASE_SECRET_KEY and SUPABASE_SERVICE_ROLE_KEY are unset");
  });

  it("continues to recognize the legacy service-role key", () => {
    const result = runPreflight({ SUPABASE_SERVICE_ROLE_KEY: "legacy-service-role" });
    expect(result.status).toBe(0);
    expect(result.output).toContain("A server-side Supabase admin key is present");
  });

  it("warns when neither server-side admin key is configured", () => {
    const result = runPreflight({ SUPABASE_SECRET_KEY: " ", SUPABASE_SERVICE_ROLE_KEY: "" });
    expect(result.status).toBe(0);
    expect(result.output).toContain("SUPABASE_SECRET_KEY and SUPABASE_SERVICE_ROLE_KEY are unset");
  });
});
